//! 矢量 PDF 导出。
//!
//! 思路：前端把布局转换为与 SVG 预览完全同构的绘图指令（毫米坐标），
//! 本模块把指令渲染为 PDF：
//! - 格线 → PDF 线条（支持虚线）
//! - 汉字/拼音/编号 → 用本机楷体（simkai 等系统字体）提取字形轮廓，
//!   二次曲线转三次贝塞尔后作为 PDF 填充路径（无需嵌入字体，文件小、无限清晰）
//! - 笔顺笔画 → 解析 SVG 路径数据并映射为 PDF 路径
//! - 描红半透明 → PDF ExtGState 透明度
//!
//! 页面坐标系：指令为「左上角原点、y 向下、毫米」；PDF 为「左下角原点、y 向上、pt」。

use serde::Deserialize;
use std::path::PathBuf;
use ttf_parser::{Face, GlyphId, OutlineBuilder};

const PT_PER_MM: f32 = 72.0 / 25.4;

/* ------------------------------------------------------------------ */
/* 指令模型（与前端 src/lib/export.ts 对应）                             */
/* ------------------------------------------------------------------ */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Payload {
    pub path: String,
    pub pages: Vec<Vec<Op>>,
    pub width_mm: f32,
    pub height_mm: f32,
    /// 正文字体文件名（Windows\Fonts 下）；None 时用默认楷体优先链
    #[serde(default)]
    pub font_file: Option<String>,
}

#[derive(Deserialize)]
#[serde(tag = "t", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Op {
    Line {
        x1: f32,
        y1: f32,
        x2: f32,
        y2: f32,
        color: String,
        w: f32,
        dash: Option<Vec<f32>>,
    },
    Char {
        ch: String,
        cx: f32,
        cy: f32,
        em: f32,
        color: String,
        opacity: f32,
    },
    Text {
        str: String,
        cx: f32,
        cy: f32,
        em: f32,
        color: String,
        opacity: f32,
    },
    StrokePath {
        d: String,
        x: f32,
        y: f32,
        cell: f32,
        pct: f32,
        color: String,
        opacity: f32,
        stroke_only: Option<bool>,
        sw: Option<f32>,
    },
    Circle {
        cx: f32,
        cy: f32,
        r: f32,
        color: String,
        opacity: f32,
    },
}

/* ------------------------------------------------------------------ */
/* 颜色                                                                */
/* ------------------------------------------------------------------ */

fn hex_rgb(color: &str) -> (f32, f32, f32) {
    let s = color.trim_start_matches('#');
    let v = u32::from_str_radix(s, 16).unwrap_or(0x000000);
    (
        ((v >> 16) & 0xff) as f32 / 255.0,
        ((v >> 8) & 0xff) as f32 / 255.0,
        (v & 0xff) as f32 / 255.0,
    )
}

/* ------------------------------------------------------------------ */
/* 字形轮廓提取                                                         */
/* ------------------------------------------------------------------ */

#[derive(Debug, Clone, Copy)]
enum Seg {
    Move(f32, f32),
    Line(f32, f32),
    Quad(f32, f32, f32, f32),      // ctrl, to
    Cubic(f32, f32, f32, f32, f32, f32), // c1, c2, to
    Close,
}

/// 字形轮廓收集器：在 sink 内直接应用仿射变换
/// 变换：x' = sx*x + kx*y + tx，y' = ky*x + sy*y + ty
struct Sink {
    sx: f32,
    kx: f32,
    ky: f32,
    sy: f32,
    tx: f32,
    ty: f32,
    segs: Vec<Seg>,
}

impl Sink {
    fn new(scale: f32, tx: f32, ty: f32) -> Self {
        Sink { sx: scale, kx: 0.0, ky: 0.0, sy: scale, tx, ty, segs: Vec::new() }
    }
    fn apply(&self, x: f32, y: f32) -> (f32, f32) {
        (self.sx * x + self.kx * y + self.tx, self.ky * x + self.sy * y + self.ty)
    }
}

impl OutlineBuilder for Sink {
    fn move_to(&mut self, x: f32, y: f32) {
        let p = self.apply(x, y);
        self.segs.push(Seg::Move(p.0, p.1));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        let p = self.apply(x, y);
        self.segs.push(Seg::Line(p.0, p.1));
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        let c = self.apply(x1, y1);
        let p = self.apply(x, y);
        self.segs.push(Seg::Quad(c.0, c.1, p.0, p.1));
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        let c1 = self.apply(x1, y1);
        let c2 = self.apply(x2, y2);
        let p = self.apply(x, y);
        self.segs.push(Seg::Cubic(c1.0, c1.1, c2.0, c2.1, p.0, p.1));
    }
    fn close(&mut self) {
        self.segs.push(Seg::Close);
    }
}

/// 系统字体集合：用户首选字体优先，楷体链兜底，逐字回退
struct FontSet {
    datas: Vec<Vec<u8>>,
    /// 主字体度量（归一化）：ascender 与 descender 比例
    asc: f32,
    desc: f32,
}

/// 字体候选列表：preferred（白名单文件名）排最前，后接楷体/雅黑/宋体/黑体兜底链。
/// preferred 只接受纯文件名（拒绝路径分隔符与 ".."，防目录穿越），
/// 且必须是已知字体扩展名；不合法则忽略。
fn font_candidates(preferred: Option<&str>) -> Vec<PathBuf> {
    let win = std::env::var("WINDIR").unwrap_or_else(|_| "C:\\Windows".into());
    let fonts_dir = PathBuf::from(&win).join("Fonts");
    let mut out: Vec<PathBuf> = Vec::new();
    if let Some(f) = preferred {
        let fname = f.rsplit(['\\', '/']).next().unwrap_or("");
        let ext_ok = ["ttf", "ttc", "otf"].iter().any(|e| {
            fname.to_lowercase().ends_with(&format!(".{}", e))
        });
        if !fname.is_empty() && !fname.contains("..") && ext_ok {
            out.push(fonts_dir.join(fname));
        }
    }
    for f in ["simkai.ttf", "STKAITI.TTF", "msyh.ttc", "simsun.ttc", "simhei.ttf"] {
        out.push(fonts_dir.join(f));
    }
    out
}

impl FontSet {
    fn load(preferred: Option<&str>) -> Result<Self, String> {
        let mut datas = Vec::new();
        let mut primary_metrics: Option<(f32, f32)> = None;
        for path in font_candidates(preferred) {
            if let Ok(data) = std::fs::read(&path) {
                if let Ok(face) = Face::parse(&data, 0) {
                    let upem = if face.units_per_em() == 0 { 1000.0 } else { face.units_per_em() as f32 };
                    if primary_metrics.is_none() {
                        let asc = face.ascender() as f32 / upem;
                        let desc = -(face.descender() as f32) / upem;
                        primary_metrics = Some((asc, desc));
                    }
                    datas.push(data);
                }
            }
        }
        if datas.is_empty() {
            return Err("未找到可用的中文字体（需要 Windows 自带楷体/雅黑/宋体）".into());
        }
        let (asc, desc) = primary_metrics.unwrap();
        Ok(FontSet { datas, asc, desc })
    }

    /// 定位包含该字符的字体，返回 (数据索引, 字形 id, upem)
    fn locate(&self, ch: char) -> Option<(usize, GlyphId, u16)> {
        for (i, d) in self.datas.iter().enumerate() {
            if let Ok(face) = Face::parse(d, 0) {
                if let Some(gid) = face.glyph_index(ch) {
                    if gid.0 != 0 {
                        let mut probe = Sink::new(1.0, 0.0, 0.0);
                        if face.outline_glyph(gid, &mut probe).is_some() && !probe.segs.is_empty() {
                            return Some((
                                i,
                                gid,
                                if face.units_per_em() == 0 { 1000 } else { face.units_per_em() },
                            ));
                        }
                    }
                }
            }
        }
        None
    }

    fn advance(&self, idx: usize, gid: GlyphId) -> f32 {
        if let Ok(face) = Face::parse(&self.datas[idx], 0) {
            if let Some(a) = face.glyph_hor_advance(gid) {
                return a as f32;
            }
        }
        0.0
    }
}

/// 把轮廓段序列化为 PDF 路径操作（坐标已是 pt、y 向上），并以 `op` 结尾（f/s/S）
fn emit_outline(segs: &[Seg], out: &mut String, end_op: &str) {
    let mut cur = (0.0f32, 0.0f32);
    let mut started = false;
    for seg in segs {
        match *seg {
            Seg::Move(x, y) => {
                if started {
                    out.push_str(end_op);
                    out.push(' ');
                }
                out.push_str(&format!("{} {} m ", fmt(x), fmt(y)));
                cur = (x, y);
                started = true;
            }
            Seg::Line(x, y) if started => {
                out.push_str(&format!("{} {} l ", fmt(x), fmt(y)));
                cur = (x, y);
            }
            Seg::Quad(cx, cy, x, y) if started => {
                // 二次 → 三次贝塞尔
                let c1 = (cur.0 + 2.0 / 3.0 * (cx - cur.0), cur.1 + 2.0 / 3.0 * (cy - cur.1));
                let c2 = (x + 2.0 / 3.0 * (cx - x), y + 2.0 / 3.0 * (cy - y));
                out.push_str(&format!(
                    "{} {} {} {} {} {} c ",
                    fmt(c1.0), fmt(c1.1), fmt(c2.0), fmt(c2.1), fmt(x), fmt(y)
                ));
                cur = (x, y);
            }
            Seg::Cubic(c1x, c1y, c2x, c2y, x, y) if started => {
                out.push_str(&format!(
                    "{} {} {} {} {} {} c ",
                    fmt(c1x), fmt(c1y), fmt(c2x), fmt(c2y), fmt(x), fmt(y)
                ));
                cur = (x, y);
            }
            Seg::Close if started => {
                out.push_str("h ");
                cur = (f32::NAN, f32::NAN);
            }
            _ => {}
        }
    }
    if started {
        out.push_str(end_op);
        out.push(' ');
    }
}

fn fmt(v: f32) -> String {
    format!("{:.2}", v)
}

/* ------------------------------------------------------------------ */
/* SVG path 解析（笔顺数据，绝对指令 M/L/C/Q/Z）                          */
/* ------------------------------------------------------------------ */

fn parse_svg_path(d: &str) -> Vec<(char, Vec<f32>)> {
    let mut out = Vec::new();
    let mut cmd = ' ';
    for tok in d.split(|c: char| c == ',' || c.is_whitespace()).filter(|s| !s.is_empty()) {
        if tok.len() == 1 && tok.chars().all(|c| c.is_ascii_alphabetic()) {
            cmd = tok.chars().next().unwrap();
            out.push((cmd, Vec::new()));
        } else if let Ok(v) = tok.parse::<f32>() {
            if out.is_empty() {
                out.push((cmd, Vec::new()));
            }
            out.last_mut().unwrap().1.push(v);
        }
    }
    out
}

/* ------------------------------------------------------------------ */
/* PDF 组装                                                            */
/* ------------------------------------------------------------------ */

struct Obj {
    /// 普通对象：字典体；流对象：`<< /Length N >>`（由 assemble 自动生成）
    body: String,
    /// Some(数据) 时按 `stream ... endstream` 输出（内容流等）
    stream: Option<String>,
}

impl Obj {
    fn dict(body: impl Into<String>) -> Self {
        Obj { body: body.into(), stream: None }
    }
    fn content(data: String) -> Self {
        Obj { body: String::new(), stream: Some(data) }
    }
}

pub fn render_pdf(payload: &Payload) -> Result<Vec<u8>, String> {
    if payload.pages.is_empty() {
        return Err("字帖内容为空，无法导出".into());
    }
    let fonts = FontSet::load(payload.font_file.as_deref())?;
    let w_pt = payload.width_mm * PT_PER_MM;
    let h_pt = payload.height_mm * PT_PER_MM;

    // 收集所有 <1 的透明度 → ExtGState
    let mut opacities: Vec<f32> = Vec::new();
    for page in &payload.pages {
        for op in page {
            let o = match op {
                Op::Char { opacity, .. }
                | Op::Text { opacity, .. }
                | Op::StrokePath { opacity, .. }
                | Op::Circle { opacity, .. } => *opacity,
                Op::Line { .. } => 1.0,
            };
            let o = (o * 100.0).round() / 100.0;
            if o < 1.0 && !opacities.contains(&o) {
                opacities.push(o);
            }
        }
    }
    let gs_index = |o: f32| -> Option<usize> {
        let o = (o * 100.0).round() / 100.0;
        opacities.iter().position(|x| (*x - o).abs() < 1e-6)
    };

    let n_pages = payload.pages.len();
    let mut objs: Vec<Obj> = Vec::new();
    // obj 1: catalog, obj 2: pages（占位，最后填 kids）
    objs.push(Obj::dict(String::new()));
    objs.push(Obj::dict(String::new()));

    for page in &payload.pages {
        let mut cs = String::new();
        for op in page {
            match op {
                Op::Line { x1, y1, x2, y2, color, w, dash } => {
                    let (r, g, b) = hex_rgb(color);
                    if let Some(d) = dash {
                        cs.push_str(&format!(
                            "[{} {}] 0 d ",
                            fmt(d.first().copied().unwrap_or(1.0) * PT_PER_MM),
                            fmt(d.get(1).copied().unwrap_or(1.0) * PT_PER_MM)
                        ));
                    }
                    cs.push_str(&format!(
                        "{:.3} {:.3} {:.3} RG {} w {} {} m {} {} l S ",
                        r, g, b, fmt(w * PT_PER_MM), fmt(x1 * PT_PER_MM), fmt(h_pt - y1 * PT_PER_MM), fmt(x2 * PT_PER_MM), fmt(h_pt - y2 * PT_PER_MM)
                    ));
                    if dash.is_some() {
                        cs.push_str("[] 0 d ");
                    }
                }
                Op::Char { ch, cx, cy, em, color, opacity } => {
                    draw_text(&fonts, ch, *cx, *cy, *em, &hex_rgb(color), gs_index(*opacity), h_pt, &mut cs);
                }
                Op::Text { str, cx, cy, em, color, opacity } => {
                    draw_text(&fonts, str, *cx, *cy, *em, &hex_rgb(color), gs_index(*opacity), h_pt, &mut cs);
                }
                Op::StrokePath { d, x, y, cell, pct, color, opacity, stroke_only, sw } => {
                    draw_stroke_path(d, *x, *y, *cell, *pct, &hex_rgb(color), *opacity, *stroke_only, *sw, h_pt, &gs_index, &mut cs);
                }
                Op::Circle { cx, cy, r, color, opacity } => {
                    draw_circle(*cx, *cy, *r, &hex_rgb(color), *opacity, h_pt, &gs_index, &mut cs);
                }
            }
        }
        // page 对象与内容流
        objs.push(Obj::dict(String::new())); // page（占位）
        objs.push(Obj::content(cs)); // content stream
    }

    // ExtGState 对象
    for &o in &opacities {
        objs.push(Obj::dict(format!(
            "<< /Type /ExtGState /ca {:.2} /CA {:.2} >>",
            o, o
        )));
    }

    // 填充 page 对象（kids: obj 3,5,7...；content: 4,6,8...）
    let gs_base = (3 + 2 * n_pages) as u32;
    let mut extg = String::from("<< /ExtGState << ");
    for (i, _) in opacities.iter().enumerate() {
        extg.push_str(&format!("/G{} {} 0 R ", i, gs_base + i as u32));
    }
    extg.push_str(">> >>");

    let kids: Vec<String> = (0..n_pages)
        .map(|i| format!("{} 0 R", 3 + 2 * i))
        .collect();
    objs[1].body = format!(
        "<< /Type /Pages /Kids [{}] /Count {} >>",
        kids.join(" "),
        n_pages
    );
    for i in 0..n_pages {
        let page_obj = 3 + 2 * i;
        let content_obj = page_obj + 1;
        objs[(page_obj - 1) as usize].body = format!(
            "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {:.2} {:.2}] /Resources {} /Contents {} 0 R >>",
            w_pt, h_pt, extg, content_obj
        );
    }
    objs[0].body = "<< /Type /Catalog /Pages 2 0 R >>".to_string();

    assemble(objs)
}

/// 绘制居中文本（cx,cy 为毫米坐标的视觉中心点）
fn draw_text(
    fonts: &FontSet,
    text: &str,
    cx: f32,
    cy: f32,
    em: f32,
    color: &(f32, f32, f32),
    gs: Option<usize>,
    h_pt: f32,
    cs: &mut String,
) {
    // 总宽（pt）
    let mut chars_tokens: Vec<(usize, GlyphId, u16, f32)> = Vec::new(); // (idx, gid, upem, advance_pt)
    let mut total = 0.0;
    for ch in text.chars() {
        if ch.is_whitespace() {
            total += em * PT_PER_MM * 0.5;
            continue;
        }
        if let Some((idx, gid, upem)) = fonts.locate(ch) {
            let scale = em * PT_PER_MM / upem as f32;
            let adv = fonts.advance(idx, gid) * scale;
            chars_tokens.push((idx, gid, upem, adv));
            total += adv;
        }
    }
    if chars_tokens.is_empty() {
        return;
    }
    let cx_pt = cx * PT_PER_MM;
    let baseline = h_pt - cy * PT_PER_MM - (fonts.asc - fonts.desc) / 2.0 * em * PT_PER_MM;
    if let Some(i) = gs {
        cs.push_str(&format!("/G{} gs ", i));
    }
    cs.push_str(&format!("{:.3} {:.3} {:.3} rg ", color.0, color.1, color.2));
    let mut pen = cx_pt - total / 2.0;
    for (idx, gid, upem, adv) in chars_tokens {
        let scale = em * PT_PER_MM / upem as f32;
        let mut sink = Sink::new(scale, pen, baseline);
        if let Ok(face) = Face::parse(&fonts.datas[idx], 0) {
            if face.outline_glyph(gid, &mut sink).is_some() {
                emit_outline(&sink.segs, cs, "f");
            }
        }
        pen += adv;
    }
}

/// 绘制笔顺笔画路径（前端 hanzi 1024 坐标 → 格子映射，与 SVG 预览一致）
#[allow(clippy::too_many_arguments)]
fn draw_stroke_path(
    d: &str,
    x: f32,
    y: f32,
    cell: f32,
    pct: f32,
    color: &(f32, f32, f32),
    opacity: f32,
    stroke_only: Option<bool>,
    sw: Option<f32>,
    h_pt: f32,
    gs_index: &dyn Fn(f32) -> Option<usize>,
    cs: &mut String,
) {
    let s = cell * pct / 900.0;
    let ox = (cell - 1024.0 * s) / 2.0;
    let oy = (cell - 900.0 * s) / 2.0;
    let tx = |ux: f32| -> f32 { (x + ox + ux * s) * PT_PER_MM };
    let ty = |uy: f32| -> f32 { h_pt - (y + oy + (900.0 - uy) * s) * PT_PER_MM };

    if let Some(i) = gs_index(opacity) {
        cs.push_str(&format!("/G{} gs ", i));
    }
    let stroke = stroke_only.unwrap_or(false);
    if stroke {
        let (r, g, b) = *color;
        cs.push_str(&format!(
            "{:.3} {:.3} {:.3} RG {} w ",
            r, g, b, fmt(sw.unwrap_or(0.12) * PT_PER_MM)
        ));
    } else {
        let (r, g, b) = *color;
        cs.push_str(&format!("{:.3} {:.3} {:.3} rg ", r, g, b));
    }

    let mut cur = (0.0f32, 0.0f32);
    let mut started = false;
    let end_op = if stroke { "S" } else { "f" };
    for (cmd, args) in parse_svg_path(d) {
        match cmd {
            'M' if args.len() >= 2 => {
                if started {
                    cs.push_str(end_op);
                    cs.push(' ');
                }
                cur = (tx(args[0]), ty(args[1]));
                cs.push_str(&format!("{} {} m ", fmt(cur.0), fmt(cur.1)));
                started = true;
            }
            'L' if args.len() >= 2 && started => {
                cur = (tx(args[0]), ty(args[1]));
                cs.push_str(&format!("{} {} l ", fmt(cur.0), fmt(cur.1)));
            }
            'Q' if args.len() >= 4 && started => {
                let c = (tx(args[0]), ty(args[1]));
                let p = (tx(args[2]), ty(args[3]));
                let c1 = (cur.0 + 2.0 / 3.0 * (c.0 - cur.0), cur.1 + 2.0 / 3.0 * (c.1 - cur.1));
                let c2 = (p.0 + 2.0 / 3.0 * (c.0 - p.0), p.1 + 2.0 / 3.0 * (c.1 - p.1));
                cs.push_str(&format!(
                    "{} {} {} {} {} {} c ",
                    fmt(c1.0), fmt(c1.1), fmt(c2.0), fmt(c2.1), fmt(p.0), fmt(p.1)
                ));
                cur = p;
            }
            'C' if args.len() >= 6 && started => {
                let p = (tx(args[4]), ty(args[5]));
                cs.push_str(&format!(
                    "{} {} {} {} {} {} c ",
                    fmt(tx(args[0])), fmt(ty(args[1])), fmt(tx(args[2])), fmt(ty(args[3])), fmt(p.0), fmt(p.1)
                ));
                cur = p;
            }
            'Z' if started => {
                cs.push_str("h ");
            }
            _ => {}
        }
    }
    if started {
        cs.push_str(end_op);
        cs.push(' ');
    }
}

fn draw_circle(
    cx: f32,
    cy: f32,
    r: f32,
    color: &(f32, f32, f32),
    opacity: f32,
    h_pt: f32,
    gs_index: &dyn Fn(f32) -> Option<usize>,
    cs: &mut String,
) {
    let k = 0.552_284_7f32 * r;
    let x = cx * PT_PER_MM;
    let y = h_pt - cy * PT_PER_MM;
    let rr = r * PT_PER_MM;
    if let Some(i) = gs_index(opacity) {
        cs.push_str(&format!("/G{} gs ", i));
    }
    let (r0, g0, b0) = *color;
    cs.push_str(&format!("{:.3} {:.3} {:.3} rg ", r0, g0, b0));
    cs.push_str(&format!(
        "{} {} m \
         {} {} {} {} {} {} c \
         {} {} {} {} {} {} c \
         {} {} {} {} {} {} c \
         {} {} {} {} {} {} c f ",
        fmt(x - rr), fmt(y),
        fmt(x - rr), fmt(y + k), fmt(x - k), fmt(y + rr), fmt(x), fmt(y + rr),
        fmt(x + k), fmt(y + rr), fmt(x + rr), fmt(y + k), fmt(x + rr), fmt(y),
        fmt(x + rr), fmt(y - k), fmt(x + k), fmt(y - rr), fmt(x), fmt(y - rr),
        fmt(x - k), fmt(y - rr), fmt(x - rr), fmt(y - k), fmt(x - rr), fmt(y),
    ));
}

/// 组装 PDF 文件（对象编号从 1 开始）
fn assemble(objs: Vec<Obj>) -> Result<Vec<u8>, String> {
    let mut out: Vec<u8> = Vec::new();
    out.extend_from_slice(b"%PDF-1.7\n%\xe2\xe3\xcf\xd3\n");
    let mut offsets = Vec::with_capacity(objs.len() + 1);
    for (i, obj) in objs.iter().enumerate() {
        offsets.push(out.len() as u32);
        match &obj.stream {
            None => {
                out.extend_from_slice(format!("{} 0 obj\n{}\nendobj\n", i + 1, obj.body).as_bytes());
            }
            Some(data) => {
                // 内容流：/Length 必须等于 stream 数据的精确字节数
                out.extend_from_slice(
                    format!(
                        "{} 0 obj\n<< /Length {} >>\nstream\n",
                        i + 1,
                        data.as_bytes().len()
                    )
                    .as_bytes(),
                );
                out.extend_from_slice(data.as_bytes());
                out.extend_from_slice(b"\nendstream\nendobj\n");
            }
        }
    }
    let xref_pos = out.len() as u32;
    let count = objs.len() + 1;
    out.extend_from_slice(format!("xref\n0 {}\n", count).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in &offsets {
        out.extend_from_slice(format!("{:010} 00000 n \n", off).as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            count, xref_pos
        )
        .as_bytes(),
    );
    Ok(out)
}

/* ------------------------------------------------------------------ */
/* Tauri 命令                                                          */
/* ------------------------------------------------------------------ */

/// Tauri 命令入口（在 lib.rs 中用 #[tauri::command] 包装）
pub async fn export_pdf(app: tauri::AppHandle, payload: Payload) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || export_sync(app, payload))
        .await
        .map_err(|e| format!("导出任务失败：{e}"))?
}

fn export_sync(app: tauri::AppHandle, payload: Payload) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::{DialogExt, FilePath};

    let default_name = if payload.path.is_empty() { "字帖.pdf".to_string() } else { payload.path.clone() };
    let file = app
        .dialog()
        .file()
        .add_filter("PDF 文件", &["pdf"])
        .set_file_name(&default_name)
        .blocking_save_file();
    let Some(file) = file else {
        return Ok(None);
    };
    let path: PathBuf = match file {
        FilePath::Path(p) => p,
        FilePath::Url(u) => u
            .to_file_path()
            .map_err(|_| "无效的保存路径".to_string())?,
    };
    let bytes = render_pdf(&payload)?;
    std::fs::write(&path, &bytes).map_err(|e| format!("写入 PDF 失败：{e}"))?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/* ------------------------------------------------------------------ */
/* 测试：锁住前后端报文契约                                              */
/* ------------------------------------------------------------------ */

#[cfg(test)]
mod tests {
    use super::*;

    /// 与前端 `src/lib/export.ts` 的 `PdfPayload` / `PdfOp` 完全一致的报文。
    /// 前端一律 camelCase；Rust 侧靠 `#[serde(rename_all = "camelCase")]` 对齐。
    /// 一旦两边字段名不一致，下面的测试会立即失败（曾因缺 rename 导致导出报
    /// "missing field `width_mm`"）。
    const FRONTEND_JSON: &str = r##"{
      "path": "字帖_春天.pdf",
      "widthMm": 210.0,
      "heightMm": 297.0,
      "pages": [
        [
          { "t": "line", "x1": 20, "y1": 20, "x2": 60, "y2": 20, "color": "#cccccc", "w": 0.28 },
          { "t": "line", "x1": 20, "y1": 20, "x2": 60, "y2": 60, "color": "#cccccc", "w": 0.15, "dash": [1.1, 0.8] },
          { "t": "char", "ch": "春", "cx": 40, "cy": 40, "em": 32, "color": "#111111", "opacity": 1 },
          { "t": "char", "ch": "天", "cx": 80, "cy": 40, "em": 32, "color": "#c9c9c9", "opacity": 0.35 },
          { "t": "text", "str": "chun", "cx": 40, "cy": 18, "em": 6, "color": "#4a4a4a", "opacity": 1 },
          { "t": "strokePath", "d": "M 100 800 L 800 800", "x": 20, "y": 20, "cell": 40, "pct": 0.8, "color": "#d43535", "opacity": 1, "strokeOnly": false, "sw": 0.12 },
          { "t": "strokePath", "d": "M 100 400 Q 400 900 900 400", "x": 20, "y": 20, "cell": 40, "pct": 0.8, "color": "#d9d9d9", "opacity": 1, "strokeOnly": true, "sw": 0.12 },
          { "t": "circle", "cx": 30, "cy": 30, "r": 1.2, "color": "#d43535", "opacity": 1 }
        ],
        [{ "t": "char", "ch": "天", "cx": 40, "cy": 40, "em": 32, "color": "#c9c9c9", "opacity": 0.35 }]
      ]
    }"##;

    #[test]
    fn frontend_payload_deserializes() {
        let p: Payload = serde_json::from_str(FRONTEND_JSON).expect("前端报文必须能反序列化");
        assert_eq!(p.path, "字帖_春天.pdf");
        assert_eq!(p.width_mm, 210.0);
        assert_eq!(p.height_mm, 297.0);
        assert_eq!(p.pages.len(), 2, "应解析出 2 页");
        assert_eq!(p.pages[0].len(), 8, "第一页 8 条指令");
        assert_eq!(p.pages[1].len(), 1, "第二页 1 条指令");
    }

    #[test]
    fn render_pdf_produces_valid_pdf() {
        let p: Payload = serde_json::from_str(FRONTEND_JSON).unwrap();
        let bytes = render_pdf(&p).expect("渲染 PDF 不应失败");
        assert!(bytes.starts_with(b"%PDF-1."), "缺少 %PDF 文件头");
        let text = String::from_utf8_lossy(&bytes);
        assert!(text.contains("/Type /Catalog"), "缺少文档目录对象");
        assert_eq!(text.matches("/Type /Page ").count(), 2, "应含 2 个页面对象");
        // 内容流必须是合法的 stream 对象（曾因缺 /Length + stream 包裹导致整页空白）
        assert!(text.contains("<< /Length "), "内容流缺少 /Length 字典");
        assert_eq!(text.matches("\nstream\n").count(), 2, "应有 2 个内容流");
        assert_eq!(text.matches("\nendstream\n").count(), 2, "应有 2 个 endstream");
        assert!(text.contains(" S "), "内容流中缺少绘制指令");
        assert!(text.trim_end().ends_with("%%EOF"), "缺少 %%EOF 结束标记");
        assert!(bytes.len() > 1000, "PDF 体积异常：{} 字节", bytes.len());
    }

    #[test]
    fn empty_pages_is_rejected() {
        let json = r##"{ "path": "", "widthMm": 210.0, "heightMm": 297.0, "pages": [] }"##;
        let p: Payload = serde_json::from_str(json).unwrap();
        assert!(render_pdf(&p).is_err(), "空内容应报错而非生成空文件");
    }

    #[test]
    fn font_candidates_ordering_and_safety() {
        // None → 默认楷体链打头
        let c = font_candidates(None);
        assert!(c[0].ends_with("simkai.ttf"), "默认首选应为楷体");
        // 合法文件名 → 排最前，后接兜底链
        let c = font_candidates(Some("simhei.ttf"));
        assert!(c[0].ends_with("simhei.ttf"), "用户字体应排首选");
        assert!(c.len() > 1 && c[1].ends_with("simkai.ttf"), "兜底链应保留");
        // 路径穿越/目录成分 → 只取文件名部分，绝不拼出 Fonts 之外的路径
        for bad in [
            "..\\..\\windows\\system32\\evil.ttf",
            "C:/evil/x.ttf",
            "/etc/passwd.ttf",
            "..\\evil.ttf",
        ] {
            let c = font_candidates(Some(bad));
            let first = c[0].to_string_lossy().to_lowercase();
            assert!(
                first.contains("fonts") && !first.contains("system32") && !first.contains("/etc/"),
                "疑似路径穿越：{bad} → {first}"
            );
        }
        // 非字体扩展名 → 忽略
        let c = font_candidates(Some("evil.exe"));
        assert!(c[0].ends_with("simkai.ttf"), "非字体文件应被忽略");
    }

    /// 字体切换样本：由 `node .tmp/gen-payload.cjs chars <fontKey>` 生成，
    /// 验证 fontFile 参数贯穿前后端并产出可渲染 PDF。
    /// 生成 + 执行：
    ///   ./node_modules/.bin/esbuild .tmp/gen-payload.ts --bundle --platform=node --format=cjs --outfile=.tmp/gen-payload.cjs
    ///   for k in kaiti heiti fangsong; do node .tmp/gen-payload.cjs chars $k > .tmp/payload-font-$k.json; done
    ///   cargo test --lib -- --ignored --nocapture render_font_samples
    #[test]
    #[ignore = "需要先由 node 生成 .tmp/payload-font-*.json"]
    fn render_font_samples() {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        for key in ["kaiti", "heiti", "fangsong"] {
            let src = base.join(format!(".tmp/payload-font-{key}.json"));
            assert!(src.exists(), "缺少样本 {}", src.display());
            let text = std::fs::read_to_string(&src).unwrap();
            let payload: Payload = serde_json::from_str(&text)
                .unwrap_or_else(|e| panic!("字体样本 {key} 反序列化失败：{e}"));
            let expect = match key {
                "kaiti" => "simkai.ttf",
                "heiti" => "simhei.ttf",
                "fangsong" => "simfang.ttf",
                _ => panic!("未知字体 key"),
            };
            assert_eq!(
                payload.font_file.as_deref(),
                Some(expect),
                "报文里的 fontFile 与预期不一致"
            );
            let bytes = render_pdf(&payload)
                .unwrap_or_else(|e| panic!("字体样本 {key} 渲染失败：{e}"));
            let out = base.join(format!(".tmp/sample-font-{key}.pdf"));
            std::fs::write(&out, &bytes).unwrap();
            println!("OK  font={key}: → {}（{} 字节）", out.display(), bytes.len());
        }
    }

    /// 端到端样本：渲染「前端真实生成」的报文（由 buildLayout + buildPdfPayload 产出）。
    /// 运行前先生成样本：`bash scripts/gen-sample.sh`
    /// 执行：`cargo test --lib -- --ignored --nocapture`
    #[test]
    #[ignore = "需要先由 node 生成 .tmp/payload-*.json"]
    fn render_frontend_samples() {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
        for kind in ["chars", "strokes"] {
            let src = base.join(format!(".tmp/payload-{kind}.json"));
            assert!(
                src.exists(),
                "缺少样本报文 {}，请先运行 scripts/gen-sample.sh",
                src.display()
            );
            let text = std::fs::read_to_string(&src).unwrap();
            let payload: Payload = serde_json::from_str(&text)
                .unwrap_or_else(|e| panic!("前端样本 {kind} 反序列化失败：{e}"));
            let bytes = render_pdf(&payload)
                .unwrap_or_else(|e| panic!("前端样本 {kind} 渲染失败：{e}"));
            let out = base.join(format!(".tmp/sample-{kind}.pdf"));
            std::fs::write(&out, &bytes).unwrap();
            println!(
                "OK  {kind}: {} 页 → {}（{} 字节）",
                payload.pages.len(),
                out.display(),
                bytes.len()
            );
        }
    }
}

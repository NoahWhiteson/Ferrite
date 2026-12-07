#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::VecDeque;
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use eframe::egui;
use eframe::egui::{Align, Color32, CornerRadius, Frame, Layout, Margin, Sense, Stroke, Vec2};
use shadcn_egui::components::icon::paint_icon;
use shadcn_egui::icons::hugeicons;
use shadcn_egui::Icon;

const BG: Color32 = Color32::from_rgb(0x1a, 0x1a, 0x1a);
const INPUT_BG: Color32 = Color32::from_rgb(0x28, 0x28, 0x28);
const INPUT_TEXT: Color32 = Color32::from_rgb(0xee, 0xee, 0xee);
const SEND_FILL: Color32 = Color32::from_rgb(0x3a, 0x3a, 0x3a);
const SEND_FILL_HOVER: Color32 = Color32::from_rgb(0x48, 0x48, 0x48);
const SEND_ICON: Color32 = Color32::from_rgb(0xf5, 0xf5, 0xf5);
const SAMPLE_COUNT: usize = 120;
const COMPOSER_WIDTH: f32 = 560.0;
const COMPOSER_HEIGHT: f32 = 118.0;
const COMPOSER_PAD_X: f32 = 16.0;
const COMPOSER_PAD_Y: f32 = 14.0;
const COMPOSER_RADIUS: u8 = 20;
const TEXT_ROW_H: f32 = 26.0;
const TEXT_BAR_GAP: f32 = 12.0;
const TOOLBAR_GAP: f32 = 16.0;
const MODEL_BADGE_WIDTH: f32 = 168.0;
const SEND_SIZE: f32 = 34.0;
const SEND_RIGHT_INSET: f32 = 6.0;
const TOOL_HIT: f32 = 32.0;
const TOOL_ICON: f32 = 18.0;
const TOOL_COLOR: Color32 = Color32::from_rgb(0x9a, 0x9a, 0x9a);
const TOOL_COLOR_HOVER: Color32 = Color32::from_rgb(0xc8, 0xc8, 0xc8);
const MODEL_LABEL: &str = "GPT 6.2 Sol";
const OPENAI_LOGO_PX: u32 = 64;
const OPENAI_LOGO_SIZE: f32 = 16.0;
const SIDEBAR_WIDTH: f32 = 260.0;
const HEADLINE: &str = "What do you want to build today?";
const HEADLINE_SIZE: f32 = 36.0;

static OPENAI_SVG: &str = include_str!("../assets/openai.svg");

#[cfg(target_os = "macos")]
const SF_TEXT_PATH: &str = "/System/Library/Fonts/SFNS.ttf";
#[cfg(target_os = "macos")]
const SF_MONO_PATH: &str = "/System/Library/Fonts/SFNSMono.ttf";

fn install_native_ui_font(ctx: &egui::Context) {
    #[cfg(target_os = "macos")]
    if let Some(fonts) = load_macos_fonts() {
        ctx.set_fonts(fonts);
    }
}

#[cfg(target_os = "macos")]
fn load_macos_fonts() -> Option<eframe::egui::FontDefinitions> {
    use eframe::egui::{FontData, FontDefinitions, FontFamily};

    let text = std::fs::read(SF_TEXT_PATH).ok()?;
    let mono = std::fs::read(SF_MONO_PATH).ok()?;
    let mut fonts = FontDefinitions::default();
    fonts.font_data.insert(
        "sf_text".into(),
        std::sync::Arc::new(FontData::from_owned(text)),
    );
    fonts.font_data.insert(
        "sf_mono".into(),
        std::sync::Arc::new(FontData::from_owned(mono)),
    );
    fonts
        .families
        .entry(FontFamily::Proportional)
        .or_default()
        .insert(0, "sf_text".into());
    fonts
        .families
        .entry(FontFamily::Monospace)
        .or_default()
        .insert(0, "sf_mono".into());
    Some(fonts)
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_title("ADE")
            .with_inner_size([1280.0, 720.0]),
        system_font_fallback: true,
        ..Default::default()
    };

    eframe::run_native(
        "ADE",
        options,
        Box::new(|cc| {
            install_native_ui_font(&cc.egui_ctx);
            Ok(Box::new(AdeApp::default()))
        }),
    )
}

struct AdeApp {
    show_perf: bool,
    frame_times: VecDeque<Duration>,
    last_tick: Option<Instant>,
    frame_count: u64,
    fps_window_start: Instant,
    displayed_fps: f32,
    composer_text: String,
    snapshot_frames: u32,
    snapshot_saved: bool,
}

impl Default for AdeApp {
    fn default() -> Self {
        Self {
            show_perf: false,
            frame_times: VecDeque::with_capacity(SAMPLE_COUNT),
            last_tick: None,
            frame_count: 0,
            fps_window_start: Instant::now(),
            displayed_fps: 0.0,
            composer_text: String::new(),
            snapshot_frames: 0,
            snapshot_saved: false,
        }
    }
}

fn save_preview_png(path: &Path, image: Arc<egui::ColorImage>) {
    let [w, h] = image.size;
    let mut rgba = image::RgbaImage::new(w as u32, h as u32);
    for (i, px) in image.pixels.iter().enumerate() {
        let x = (i % w) as u32;
        let y = (i / w) as u32;
        rgba.put_pixel(x, y, image::Rgba([px.r(), px.g(), px.b(), px.a()]));
    }
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let _ = rgba.save(path);
}

fn maybe_snapshot_ui(app: &mut AdeApp, ctx: &egui::Context) {
    if app.snapshot_saved || std::env::var("ADE_SNAPSHOT").is_err() {
        return;
    }

    app.snapshot_frames += 1;
    if app.snapshot_frames == 4 {
        let path = std::env::var("ADE_SNAPSHOT_PATH")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|_| std::path::PathBuf::from("target/ui-preview.png"));
        ctx.request_screenshot(move |image| {
            save_preview_png(&path, image);
        });
    }
    if app.snapshot_frames >= 6 {
        app.snapshot_saved = true;
        ctx.send_viewport_cmd(egui::ViewportCommand::Close);
    }
}

impl AdeApp {
    fn tick_frame_clock(&mut self) {
        let now = Instant::now();
        if let Some(prev) = self.last_tick.replace(now) {
            let dt = now.saturating_duration_since(prev);
            if self.frame_times.len() >= SAMPLE_COUNT {
                self.frame_times.pop_front();
            }
            self.frame_times.push_back(dt);
        } else {
            self.fps_window_start = now;
        }

        self.frame_count += 1;
        let elapsed = now.saturating_duration_since(self.fps_window_start);
        if elapsed >= Duration::from_secs(1) {
            self.displayed_fps = self.frame_count as f32 / elapsed.as_secs_f32();
            self.frame_count = 0;
            self.fps_window_start = now;
        }
    }

    fn avg_frame_ms(&self) -> f32 {
        if self.frame_times.is_empty() {
            return 0.0;
        }
        let sum: Duration = self.frame_times.iter().copied().sum();
        sum.as_secs_f32() * 1000.0 / self.frame_times.len() as f32
    }

    fn p95_frame_ms(&self) -> f32 {
        if self.frame_times.is_empty() {
            return 0.0;
        }
        let mut samples: Vec<f32> = self
            .frame_times
            .iter()
            .map(|d| d.as_secs_f32() * 1000.0)
            .collect();
        samples.sort_by(|a, b| a.partial_cmp(b).unwrap());
        let idx = ((samples.len() as f32 * 0.95).ceil() as usize).saturating_sub(1);
        samples[idx]
    }
}

fn composer_box(ui: &mut egui::Ui, text: &mut String) {
    let size = Vec2::new(COMPOSER_WIDTH, COMPOSER_HEIGHT);
    let (frame_rect, _) = ui.allocate_exact_size(size, Sense::hover());

    ui.painter().rect(
        frame_rect,
        CornerRadius::same(COMPOSER_RADIUS),
        INPUT_BG,
        Stroke::NONE,
        egui::StrokeKind::Inside,
    );

    let inner = frame_rect.shrink2(Vec2::new(COMPOSER_PAD_X, COMPOSER_PAD_Y));
    let bar_h = SEND_SIZE.max(TOOL_HIT);
    let bar_top = inner.max.y - bar_h;

    let text_rect = egui::Rect::from_min_max(
        inner.min,
        egui::pos2(inner.max.x, inner.min.y + TEXT_ROW_H),
    );
    let model_rect = egui::Rect::from_min_size(
        egui::pos2(inner.min.x, bar_top + (bar_h - TOOL_HIT) * 0.5),
        Vec2::new(MODEL_BADGE_WIDTH, TOOL_HIT),
    );
    let attach_rect = egui::Rect::from_min_size(
        egui::pos2(model_rect.max.x + TOOLBAR_GAP, bar_top + (bar_h - TOOL_HIT) * 0.5),
        Vec2::splat(TOOL_HIT),
    );
    let send_rect = egui::Rect::from_min_size(
        egui::pos2(
            inner.max.x - SEND_SIZE - SEND_RIGHT_INSET,
            bar_top + (bar_h - SEND_SIZE) * 0.5,
        ),
        Vec2::splat(SEND_SIZE),
    );

    ui.scope_builder(egui::UiBuilder::new().max_rect(inner), |ui| {
        ui.put(
            text_rect,
            egui::TextEdit::singleline(text)
                .frame(Frame::NONE)
                .margin(Margin::ZERO)
                .desired_width(f32::INFINITY)
                .text_color(INPUT_TEXT)
                .hint_text("Ask ADE…"),
        );
        ui.put(model_rect, ModelBadge);
        ui.put(attach_rect, ToolIcon(&hugeicons::ATTACHMENT));
        ui.put(send_rect, SendButton);
    });
}

fn sidebar_draft(ui: &mut egui::Ui) {
    ui.add_space(20.0);
    ui.horizontal(|ui| {
        ui.add_space(16.0);
        ui.label(
            egui::RichText::new("ADE")
                .size(18.0)
                .strong()
                .color(Color32::WHITE),
        );
    });

    ui.add_space(24.0);
    ui.horizontal(|ui| {
        ui.add_space(12.0);
        ui.vertical(|ui| {
            ui.set_width(SIDEBAR_WIDTH - 24.0);
            for label in ["Projects", "Recent", "Settings"] {
                let row_h = 36.0;
                let (rect, response) =
                    ui.allocate_exact_size(Vec2::new(ui.available_width(), row_h), Sense::click());
                if ui.is_rect_visible(rect) {
                    let text_color = if response.hovered() {
                        TOOL_COLOR_HOVER
                    } else {
                        TOOL_COLOR
                    };
                    if response.hovered() {
                        ui.painter().rect_filled(
                            rect.shrink2(Vec2::new(4.0, 2.0)),
                            CornerRadius::same(8),
                            Color32::from_rgb(0x32, 0x32, 0x32),
                        );
                    }
                    ui.painter().text(
                        egui::pos2(rect.min.x + 12.0, rect.center().y),
                        egui::Align2::LEFT_CENTER,
                        label,
                        egui::FontId::proportional(14.0),
                        text_color,
                    );
                }
            }
        });
    });
}

fn home_view(ui: &mut egui::Ui, text: &mut String) {
    let gap = 28.0;
    let block_h = HEADLINE_SIZE + 8.0 + gap + COMPOSER_HEIGHT;

    ui.allocate_ui(ui.available_size(), |ui| {
        ui.with_layout(Layout::top_down(Align::Center), |ui| {
            let pad = ((ui.available_height() - block_h) * 0.5).max(0.0);
            ui.add_space(pad);
            ui.label(
                egui::RichText::new(HEADLINE)
                    .size(HEADLINE_SIZE)
                    .strong()
                    .color(Color32::WHITE),
            );
            ui.add_space(gap);
            composer_box(ui, text);
            ui.add_space(pad);
        });
    });
}

fn openai_logo_texture(ctx: &egui::Context) -> egui::TextureHandle {
    let cache_id = egui::Id::new("openai_logo_handle");
    if let Some(tex) = ctx.data_mut(|d| d.get_temp::<egui::TextureHandle>(cache_id)) {
        return tex;
    }

    let tree = usvg::Tree::from_str(OPENAI_SVG, &usvg::Options::default())
        .expect("openai svg should parse");
    let mut pixmap =
        tiny_skia::Pixmap::new(OPENAI_LOGO_PX, OPENAI_LOGO_PX).expect("pixmap alloc");
    let scale = OPENAI_LOGO_PX as f32 / tree.size().width().max(tree.size().height());
    let transform = tiny_skia::Transform::from_scale(scale, scale);
    resvg::render(&tree, transform, &mut pixmap.as_mut());

    let pixels: Vec<Color32> = pixmap
        .pixels()
        .iter()
        .map(|p| Color32::from_rgba_unmultiplied(p.red(), p.green(), p.blue(), p.alpha()))
        .collect();

    let image = egui::ColorImage {
        size: [OPENAI_LOGO_PX as usize, OPENAI_LOGO_PX as usize],
        source_size: Vec2::splat(OPENAI_LOGO_PX as f32),
        pixels,
    };

    let tex = ctx.load_texture("openai_logo", image, egui::TextureOptions::LINEAR);
    ctx.data_mut(|d| d.insert_temp(cache_id, tex.clone()));
    tex
}

struct ModelBadge;

impl egui::Widget for ModelBadge {
    fn ui(self, ui: &mut egui::Ui) -> egui::Response {
        ui.horizontal(|ui| {
            ui.spacing_mut().item_spacing.x = 8.0;
            let color = if ui.response().hovered() {
                TOOL_COLOR_HOVER
            } else {
                TOOL_COLOR
            };
            let logo = openai_logo_texture(ui.ctx());
            ui.add(
                egui::Image::new((logo.id(), Vec2::splat(OPENAI_LOGO_PX as f32)))
                    .fit_to_exact_size(Vec2::splat(OPENAI_LOGO_SIZE))
                    .tint(color),
            );
            ui.label(
                egui::RichText::new(MODEL_LABEL)
                    .size(13.0)
                    .color(color),
            );
        })
        .response
    }
}

struct ToolIcon<'a>(&'a Icon);

impl egui::Widget for ToolIcon<'_> {
    fn ui(self, ui: &mut egui::Ui) -> egui::Response {
        let rect = ui.max_rect();
        let response = ui.interact(rect, ui.id().with("tool"), Sense::click());
        if ui.is_rect_visible(rect) {
            let color = if response.hovered() {
                TOOL_COLOR_HOVER
            } else {
                TOOL_COLOR
            };
            let pad = (rect.width().min(rect.height()) - TOOL_ICON) * 0.5;
            paint_icon(ui.painter(), rect.shrink(pad.max(0.0)), self.0, color, 2.0);
        }
        response
    }
}

struct SendButton;

impl egui::Widget for SendButton {
    fn ui(self, ui: &mut egui::Ui) -> egui::Response {
        let rect = ui.max_rect();
        let response = ui.interact(rect, ui.id().with("send"), Sense::click());

        if ui.is_rect_visible(rect) {
            let side = rect.width().min(rect.height());
            let fill = if response.hovered() {
                SEND_FILL_HOVER
            } else {
                SEND_FILL
            };
            ui.painter().circle_filled(rect.center(), side * 0.5, fill);
            paint_icon(
                ui.painter(),
                rect.shrink(side * 0.26),
                &hugeicons::SEND,
                SEND_ICON,
                2.0,
            );
        }

        response
    }
}

impl eframe::App for AdeApp {
    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {
        self.tick_frame_clock();

        ui.ctx().input(|i| {
            if i.modifiers.shift && i.key_pressed(egui::Key::F) {
                self.show_perf = !self.show_perf;
            }
        });

        let mut visuals = egui::Visuals::dark();
        visuals.panel_fill = BG;
        visuals.window_fill = BG;
        visuals.extreme_bg_color = BG;
        visuals.widgets.inactive.bg_fill = INPUT_BG;
        visuals.widgets.inactive.fg_stroke = Stroke::NONE;
        visuals.widgets.hovered.fg_stroke = Stroke::NONE;
        visuals.widgets.active.fg_stroke = Stroke::NONE;
        visuals.selection.bg_fill = Color32::from_rgb(0x38, 0x38, 0x38);
        visuals.weak_text_color = Some(Color32::from_rgb(0x8a, 0x8a, 0x8a));
        ui.ctx().set_visuals(visuals);

        egui::Panel::left("ade_sidebar")
            .resizable(false)
            .exact_size(SIDEBAR_WIDTH)
            .show_separator_line(false)
            .frame(Frame::NONE.fill(INPUT_BG))
            .show(ui, |ui| {
                sidebar_draft(ui);
            });

        egui::CentralPanel::default()
            .frame(Frame::NONE.fill(BG))
            .show(ui, |ui| {
                home_view(ui, &mut self.composer_text);
            });

        if self.show_perf {
            let latest_ms = self
                .frame_times
                .back()
                .map(|d| d.as_secs_f32() * 1000.0)
                .unwrap_or(0.0);

            egui::Window::new("Performance")
                .title_bar(false)
                .resizable(false)
                .collapsible(false)
                .anchor(egui::Align2::LEFT_TOP, [12.0, 12.0])
                .frame(
                    Frame::popup(ui.style().as_ref())
                        .fill(Color32::from_rgba_unmultiplied(0, 0, 0, 210)),
                )
                .show(ui.ctx(), |ui| {
                    ui.set_min_width(220.0);
                    ui.label(egui::RichText::new("Performance").strong());
                    ui.separator();
                    ui.label(format!("FPS: {:.1}", self.displayed_fps));
                    ui.label(format!("Frame: {:.2} ms", latest_ms));
                    ui.label(format!("Avg ({SAMPLE_COUNT}): {:.2} ms", self.avg_frame_ms()));
                    ui.label(format!("P95: {:.2} ms", self.p95_frame_ms()));
                    let cpu = frame
                        .info()
                        .cpu_usage
                        .map(|u| format!("{u:.1}%"))
                        .unwrap_or_else(|| "n/a".into());
                    ui.label(format!("CPU (est.): {cpu}"));
                    ui.label(format!("Scale: {:.2} px/pt", ui.ctx().pixels_per_point()));
                    ui.separator();
                    ui.label(
                        egui::RichText::new("Shift+F — hide")
                            .small()
                            .color(Color32::GRAY),
                    );
                });
        }

        if self.show_perf {
            ui.ctx().request_repaint();
        }

        maybe_snapshot_ui(self, ui.ctx());
    }

    fn clear_color(&self, _visuals: &egui::Visuals) -> [f32; 4] {
        [0x1a as f32 / 255.0, 0x1a as f32 / 255.0, 0x1a as f32 / 255.0, 1.0]
    }
}

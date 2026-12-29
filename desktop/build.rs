use std::env;
use std::fs;
use std::path::{Path, PathBuf};

fn collect_files(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let entries = match fs::read_dir(dir) {
        Ok(e) => e,
        Err(_) => return,
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_files(root, &path, out);
        } else if path.is_file() {
            if let Ok(rel) = path.strip_prefix(root) {
                let web_path = format!(
                    "/{}",
                    rel.to_string_lossy().replace('\\', "/")
                );
                out.push((web_path, path));
            }
        }
    }
}

/// Generates a crisp 32x32 RGBA blue Dobble icon (overlapping white rings on rounded blue tile)
/// and writes both a Windows .ico file and raw RGBA bytes for the tao window icon.
fn generate_app_icon(out_dir: &Path) -> PathBuf {
    let size: usize = 32;
    let mut rgba = vec![0u8; size * size * 4];

    for y in 0..size {
        for x in 0..size {
            let fx = x as f32 + 0.5;
            let fy = y as f32 + 0.5;

            // Rounded square background (r = 7)
            let half = size as f32 * 0.5;
            let corner_r = 7.5f32;
            let dx = (fx - half).abs() - (half - corner_r);
            let dy = (fy - half).abs() - (half - corner_r);
            let outside_dist = dx.max(0.0).hypot(dy.max(0.0)) - corner_r;

            let idx = (y * size + x) * 4;
            if outside_dist > 0.6 {
                continue; // transparent outside rounded corner
            }

            let alpha = ((0.6 - outside_dist).clamp(0.0, 1.0) * 255.0) as u8;
            // Smooth gradient from #2563eb to #3b82f6
            let t = (fx + fy) / (size as f32 * 2.0);
            let mut r = (37.0 + (59.0 - 37.0) * t) as f32;
            let mut g = (99.0 + (130.0 - 99.0) * t) as f32;
            let mut b = (235.0 + (246.0 - 235.0) * t) as f32;

            // Two overlapping white Dobble rings + center dot
            let d1 = ((fx - 12.2).hypot(fy - 16.0) - 6.8).abs();
            let d2 = ((fx - 19.8).hypot(fy - 16.0) - 6.8).abs();
            let dot = (fx - 16.0).hypot(fy - 16.0);

            let ring_mix = (1.6 - d1).clamp(0.0, 1.0)
                .max((1.5 - d2).clamp(0.0, 1.0) * 0.85)
                .max((2.4 - dot).clamp(0.0, 1.0));

            if ring_mix > 0.0 {
                r = r + (255.0 - r) * ring_mix;
                g = g + (255.0 - g) * ring_mix;
                b = b + (255.0 - b) * ring_mix;
            }

            rgba[idx] = r.round() as u8;
            rgba[idx + 1] = g.round() as u8;
            rgba[idx + 2] = b.round() as u8;
            rgba[idx + 3] = alpha;
        }
    }

    // Write raw RGBA for runtime window icon
    let rgba_path = out_dir.join("icon-32.rgba");
    fs::write(&rgba_path, &rgba).expect("write icon-32.rgba");

    // Build a valid 32-bit BGRA BMP-encoded Windows .ico file
    let mut ico = Vec::new();
    // ICONDIR header (6 bytes)
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]);
    let bmp_header_size: u32 = 40;
    let pixel_bytes: u32 = (size * size * 4) as u32;
    let mask_row_bytes: u32 = ((size + 31) / 32 * 4) as u32;
    let mask_bytes: u32 = mask_row_bytes * size as u32;
    let image_size: u32 = bmp_header_size + pixel_bytes + mask_bytes;
    let image_offset: u32 = 6 + 16;

    // ICONDIRENTRY (16 bytes)
    ico.push(size as u8);
    ico.push(size as u8);
    ico.push(0);
    ico.push(0);
    ico.extend_from_slice(&1u16.to_le_bytes()); // planes
    ico.extend_from_slice(&32u16.to_le_bytes()); // bpp
    ico.extend_from_slice(&image_size.to_le_bytes());
    ico.extend_from_slice(&image_offset.to_le_bytes());

    // BITMAPINFOHEADER (40 bytes) — height is doubled (XOR + AND masks)
    ico.extend_from_slice(&bmp_header_size.to_le_bytes());
    ico.extend_from_slice(&(size as i32).to_le_bytes());
    ico.extend_from_slice(&((size * 2) as i32).to_le_bytes());
    ico.extend_from_slice(&1u16.to_le_bytes()); // planes
    ico.extend_from_slice(&32u16.to_le_bytes()); // bpp
    ico.extend_from_slice(&0u32.to_le_bytes()); // BI_RGB
    ico.extend_from_slice(&(pixel_bytes + mask_bytes).to_le_bytes());
    ico.extend_from_slice(&[0u8; 16]);

    // Bottom-up BGRA pixel data
    for y in (0..size).rev() {
        for x in 0..size {
            let idx = (y * size + x) * 4;
            ico.push(rgba[idx + 2]); // B
            ico.push(rgba[idx + 1]); // G
            ico.push(rgba[idx]);     // R
            ico.push(rgba[idx + 3]); // A
        }
    }
    // AND mask (all 0 because alpha channel handles transparency)
    ico.extend(std::iter::repeat(0u8).take(mask_bytes as usize));

    let ico_path = out_dir.join("app.ico");
    fs::write(&ico_path, &ico).expect("write app.ico");
    ico_path
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let dist_dir = manifest_dir.join("..").join("dist");
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());

    println!("cargo:rerun-if-changed=../dist");

    let mut files = Vec::new();
    collect_files(&dist_dir, &dist_dir, &mut files);
    files.sort_by(|a, b| a.0.cmp(&b.0));

    if files.is_empty() {
        panic!(
            "No files found in {:?}. Run `npm run build` first before compiling the portable desktop app.",
            dist_dir
        );
    }

    let mut code = String::from("pub fn get_embedded_asset(path: &str) -> Option<&'static [u8]> {\n    match path {\n");
    for (web_path, abs_path) in &files {
        println!("cargo:rerun-if-changed={}", abs_path.display());
        let escaped = abs_path
            .canonicalize()
            .unwrap_or_else(|_| abs_path.clone())
            .to_string_lossy()
            .replace('\\', "\\\\");
        code.push_str(&format!(
            "        {:?} => Some(include_bytes!(\"{}\")),\n",
            web_path, escaped
        ));
    }
    code.push_str("        _ => None,\n    }\n}\n");

    fs::write(out_dir.join("embedded_assets.rs"), code).expect("write embedded_assets.rs");

    let ico_path = generate_app_icon(&out_dir);

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = winresource::WindowsResource::new();
        res.set_icon(ico_path.to_str().unwrap());
        res.set("ProductName", "Double Generator");
        res.set("FileDescription", "Double Generator - Portable Dobble Card Editor");
        let _ = res.compile();
    }
}

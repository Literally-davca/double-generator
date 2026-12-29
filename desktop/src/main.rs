#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::env;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::thread;

use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoop};
use tao::window::{Icon, WindowBuilder};
use wry::{WebContext, WebViewBuilder};

include!(concat!(env!("OUT_DIR"), "/embedded_assets.rs"));

const ICON_RGBA: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/icon-32.rgba"));

fn mime_for_path(path: &str) -> &'static str {
    if path.ends_with(".html") {
        "text/html; charset=utf-8"
    } else if path.ends_with(".js") || path.ends_with(".mjs") {
        "application/javascript; charset=utf-8"
    } else if path.ends_with(".css") {
        "text/css; charset=utf-8"
    } else if path.ends_with(".svg") {
        "image/svg+xml"
    } else if path.ends_with(".png") {
        "image/png"
    } else if path.ends_with(".jpg") || path.ends_with(".jpeg") {
        "image/jpeg"
    } else if path.ends_with(".webp") {
        "image/webp"
    } else if path.ends_with(".json") {
        "application/json; charset=utf-8"
    } else if path.ends_with(".woff2") {
        "font/woff2"
    } else if path.ends_with(".ico") {
        "image/x-icon"
    } else {
        "application/octet-stream"
    }
}

fn handle_client(mut stream: TcpStream) {
    let mut reader = BufReader::new(&stream);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() {
        return;
    }

    // Drain remaining request headers cleanly
    let mut header = String::new();
    while let Ok(n) = reader.read_line(&mut header) {
        if n == 0 || header == "\r\n" || header == "\n" {
            break;
        }
        header.clear();
    }

    let raw_target = request_line
        .split_whitespace()
        .nth(1)
        .unwrap_or("/");
    let clean_path = raw_target.split('?').next().unwrap_or("/");
    let lookup = if clean_path == "/" { "/index.html" } else { clean_path };

    let (body, content_type, status) = match get_embedded_asset(lookup) {
        Some(bytes) => (bytes, mime_for_path(lookup), "200 OK"),
        None => match get_embedded_asset("/index.html") {
            Some(bytes) => (bytes, "text/html; charset=utf-8", "200 OK"),
            None => (&b"Not Found"[..], "text/plain; charset=utf-8", "404 Not Found"),
        },
    };

    let response_header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(response_header.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

/// Starts a lightweight embedded loopback HTTP server on a stable preferred port (41793)
/// so IndexedDB auto-save persists reliably across restarts of the portable .exe.
fn start_embedded_server() -> String {
    let mut listener = None;
    for port in 41793u16..=41810u16 {
        if let Ok(l) = TcpListener::bind(("127.0.0.1", port)) {
            listener = Some(l);
            break;
        }
    }
    let listener = listener.unwrap_or_else(|| {
        TcpListener::bind(("127.0.0.1", 0)).expect("bind local loopback port")
    });
    let addr = listener.local_addr().expect("read bound local addr");

    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            thread::spawn(move || handle_client(stream));
        }
    });

    format!("http://{}/", addr)
}

fn webview_data_dir() -> PathBuf {
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data)
            .join("DoubleGenerator")
            .join("WebView2")
    } else {
        env::temp_dir().join("DoubleGenerator-WebView2")
    }
}

fn main() {
    let url = start_embedded_server();
    let event_loop = EventLoop::new();

    let window_icon = Icon::from_rgba(ICON_RGBA.to_vec(), 32, 32).ok();

    let window = WindowBuilder::new()
        .with_title("Double Generator")
        .with_inner_size(LogicalSize::new(1400.0, 880.0))
        .with_min_inner_size(LogicalSize::new(1024.0, 660.0))
        .with_window_icon(window_icon)
        .build(&event_loop)
        .expect("create desktop window");

    let mut web_context = WebContext::new(Some(webview_data_dir()));

    let _webview = WebViewBuilder::new_with_web_context(&mut web_context)
        .with_url(&url)
        .with_clipboard(true)
        .with_devtools(cfg!(debug_assertions))
        .build(&window)
        .expect("initialize WebView2");

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control_flow = ControlFlow::Exit;
        }
    });
}

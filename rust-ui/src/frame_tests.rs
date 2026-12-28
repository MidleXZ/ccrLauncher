//! End-to-end input checks using an isolated Win32 test window and the real UI.
use super::*;
use rust_glass::{headless::Headless, input::Event};
use std::ptr::{null, null_mut};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

struct TestWindow(windows_sys::Win32::Foundation::HWND);

impl Drop for TestWindow {
    fn drop(&mut self) {
        // SAFETY: this test owns the window and destroys it on the creating thread.
        unsafe {
            DestroyWindow(self.0);
        }
    }
}

fn click(host: &mut Headless, app: &mut LauncherApp, at: Vec2) {
    for event in [
        Event::PointerMoved(at),
        Event::PointerDown,
        Event::PointerUp,
    ] {
        host.step(app, 0.016, &[event]);
    }
    host.settle(app, 0.6);
}

#[test]
#[ignore = "needs a Windows desktop and GPU"]
fn native_controls_and_sidebar() {
    let mut host = Headless::new(1080, 700, 1.0).unwrap();
    let mut app = LauncherApp::new(true);
    let class: Vec<_> = "STATIC\0".encode_utf16().collect();
    let title: Vec<_> = "ccrLauncher\0".encode_utf16().collect();
    // SAFETY: the system class and title are NUL-terminated, all handles are
    // local to this test thread, and no external window receives test input.
    let window = TestWindow(unsafe {
        CreateWindowExW(
            WS_EX_TOOLWINDOW,
            class.as_ptr(),
            title.as_ptr(),
            WS_OVERLAPPEDWINDOW,
            0,
            0,
            1080,
            700,
            null_mut(),
            null_mut(),
            null_mut(),
            null(),
        )
    });
    assert!(!window.0.is_null());
    app.setup(&mut host.ctx);
    for _ in 0..3 {
        host.settle(&mut app, 1.0);
        std::thread::sleep(Duration::from_millis(150));
    }
    click(&mut host, &mut app, vec2(156.0, 48.0));
    assert!(app.collapsed, "visible sidebar toggle");
    click(&mut host, &mut app, vec2(49.0, 48.0));
    assert!(!app.collapsed, "expand sidebar");
    click(&mut host, &mut app, vec2(80.0, 430.0));
    assert_eq!(app.page, 6);
    // The sign-in button shows the code, also after the call has answered.
    click(&mut host, &mut app, vec2(330.0, 331.0));
    for _ in 0..3 {
        host.settle(&mut app, 0.8);
        std::thread::sleep(Duration::from_millis(100));
    }
    assert!(app.auth_open, "sign-in dialog");
    assert_eq!(app.auth.user_code, "DEMO1234");
    app.cancel_sign_in();
    host.settle(&mut app, 1.0);
    click(&mut host, &mut app, vec2(605.0, 116.0));
    assert_eq!(app.settings_tab, 2);
    for (x, command) in [
        (996.0, SC_MAXIMIZE),
        (996.0, SC_RESTORE),
        (954.0, SC_MINIMIZE),
        (1038.0, 0),
    ] {
        click(&mut host, &mut app, vec2(x, 46.0));
        let kind = if command == 0 {
            WM_CLOSE
        } else {
            WM_SYSCOMMAND
        };
        // SAFETY: only dispatch commands sent to the test window above.
        unsafe {
            let mut msg: MSG = std::mem::zeroed();
            assert_ne!(
                PeekMessageW(&mut msg, window.0, kind, kind, PM_REMOVE),
                0,
                "missing action {command}"
            );
            assert_eq!(msg.wParam as u32, command);
            if kind == WM_CLOSE {
                break;
            }
            DispatchMessageW(&msg);
            if command == SC_MINIMIZE {
                assert_ne!(IsIconic(window.0), 0);
            } else {
                assert_eq!(IsZoomed(window.0) != 0, command == SC_MAXIMIZE);
            }
        }
    }
}

#[test]
fn installed_mods_match_by_name_or_file() {
    let mods = [("Lithium", "lithium-fabric.jar"), ("Entity Culling", "entityculling.jar")]
        .map(|(name, file)| InstalledMod { name: name.into(), file_name: file.into(), ..Default::default() });
    assert_eq!(matching_mods(&mods, " LITH "), [0]);
    assert_eq!(matching_mods(&mods, "entityculling"), [1]);
    assert_eq!(matching_mods(&mods, ""), [0, 1]);
    assert!(matching_mods(&mods, "sodium").is_empty());
}

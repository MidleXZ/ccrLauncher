// Keep the Win32 sizing and system menu styles, but let rust-glass draw the frame.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <windowsx.h>
#include <commctrl.h>
#include <cwchar>

namespace {
thread_local HWND frame = nullptr;
thread_local bool can_drag = false;

LRESULT CALLBACK frame_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp,
                            UINT_PTR id, DWORD_PTR) {
    switch (msg) {
    case WM_NCCALCSIZE: {
        // The first member of NCCALCSIZE_PARAMS is also a RECT.
        auto& r = *reinterpret_cast<RECT*>(lp);
        if (IsZoomed(hwnd)) {
            MONITORINFO monitor{sizeof(MONITORINFO)};
            if (GetMonitorInfoW(MonitorFromRect(&r, MONITOR_DEFAULTTONEAREST), &monitor))
                r = monitor.rcWork;
        }
        return 0;
    }
    case WM_NCHITTEST: {
        POINT p{GET_X_LPARAM(lp), GET_Y_LPARAM(lp)};
        ScreenToClient(hwnd, &p);
        RECT r{};
        GetClientRect(hwnd, &r);
        const auto scale = [hwnd](int n) { return MulDiv(n, GetDpiForWindow(hwnd), 96); };
        const int edge = scale(6);
        if (!IsZoomed(hwnd)) {
            const bool left = p.x < edge, right = p.x >= r.right - edge;
            if (p.y < edge) return left ? HTTOPLEFT : right ? HTTOPRIGHT : HTTOP;
            if (p.y >= r.bottom - edge) return left ? HTBOTTOMLEFT : right ? HTBOTTOMRIGHT : HTBOTTOM;
            if (left || right) return left ? HTLEFT : HTRIGHT;
        }
        // Leave the sidebar, activity button, profile and window controls interactive.
        if (can_drag && p.y < scale(76) && p.x > scale(224) && p.x < r.right - scale(404))
            return HTCAPTION;
        if (p.y < scale(14) && p.x < r.right - scale(160)) return HTCAPTION;
        return HTCLIENT;
    }
    case WM_NCDESTROY:
        RemoveWindowSubclass(hwnd, frame_proc, id);
        frame = nullptr;
        break;
    }
    return DefSubclassProc(hwnd, msg, wp, lp);
}

BOOL CALLBACK attach(HWND hwnd, LPARAM) {
    wchar_t title[64]{};
    GetWindowTextW(hwnd, title, 64);
    if (std::wcscmp(title, L"ccrLauncher") != 0) return TRUE;
    if (!SetWindowSubclass(hwnd, frame_proc, 1, 0)) return TRUE;
    frame = hwnd;
    SetWindowPos(hwnd, nullptr, 0, 0, 0, 0,
                 SWP_NOACTIVATE | SWP_NOZORDER | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED);
    return FALSE;
}
}

extern "C" int ccr_frame_state(int draggable) {
    can_drag = draggable != 0;
    if (!frame) EnumThreadWindows(GetCurrentThreadId(), attach, 0);
    return !frame ? -1 : IsZoomed(frame) ? 1 : 0;
}

extern "C" void ccr_window_action(int index) {
    if (!frame) return;
    if (index == 2) {
        // WM_CLOSE goes through the launcher's normal shutdown handler.
        PostMessageW(frame, WM_CLOSE, 0, 0);
    } else {
        const WPARAM cmd = index == 0 ? SC_MINIMIZE : IsZoomed(frame) ? SC_RESTORE : SC_MAXIMIZE;
        PostMessageW(frame, WM_SYSCOMMAND, cmd, 0);
    }
}

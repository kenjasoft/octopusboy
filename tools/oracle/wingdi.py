# -*- coding: utf-8 -*-
# Win32 helpers for the Phase 6 visual check (Python 2.7 under Wine, ctypes).
#
# grab(hwnd, w, h): read the client area of a window that THIS process owns
#   through GDI (GetDC + BitBlt + GetDIBits). Wine keeps each window's pixels in
#   its own window surface, so this reads what SDL windib put in the window. It
#   never reads the screen or the host desktop.
# post_key(hwnd, name, down): post WM_KEYDOWN / WM_KEYUP with the virtual key,
#   scan code and extended bit that a real keyboard sends. SDL 1.2 windib reads
#   these in its window procedure (SDL_dibevents.c:91-160), so this needs no
#   keyboard focus and sends nothing to other host apps.
import ctypes
from ctypes import wintypes

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32

for f, res in ((user32.GetDC, wintypes.HDC), (gdi32.CreateCompatibleDC, wintypes.HDC),
               (gdi32.CreateCompatibleBitmap, wintypes.HBITMAP),
               (gdi32.SelectObject, wintypes.HGDIOBJ), (user32.FindWindowW, wintypes.HWND)):
    f.restype = res
user32.GetDC.argtypes = [wintypes.HWND]
user32.ReleaseDC.argtypes = [wintypes.HWND, wintypes.HDC]
gdi32.CreateCompatibleDC.argtypes = [wintypes.HDC]
gdi32.CreateCompatibleBitmap.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int]
gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
gdi32.BitBlt.argtypes = [wintypes.HDC, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                         wintypes.HDC, ctypes.c_int, ctypes.c_int, wintypes.DWORD]
gdi32.GetDIBits.argtypes = [wintypes.HDC, wintypes.HBITMAP, wintypes.UINT, wintypes.UINT,
                            ctypes.c_void_p, ctypes.c_void_p, wintypes.UINT]
gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
gdi32.DeleteDC.argtypes = [wintypes.HDC]
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]

SRCCOPY = 0x00CC0020
WM_KEYDOWN = 0x0100
WM_KEYUP = 0x0101


class BITMAPINFOHEADER(ctypes.Structure):
    _fields_ = [('biSize', wintypes.DWORD), ('biWidth', wintypes.LONG), ('biHeight', wintypes.LONG),
                ('biPlanes', wintypes.WORD), ('biBitCount', wintypes.WORD),
                ('biCompression', wintypes.DWORD), ('biSizeImage', wintypes.DWORD),
                ('biXPelsPerMeter', wintypes.LONG), ('biYPelsPerMeter', wintypes.LONG),
                ('biClrUsed', wintypes.DWORD), ('biClrImportant', wintypes.DWORD)]


def grab(hwnd, w, h):
    """Return the window's client pixels as w*h*3 RGB bytes."""
    hdc = user32.GetDC(hwnd)
    if not hdc:
        raise RuntimeError('GetDC failed')
    mdc = gdi32.CreateCompatibleDC(hdc)
    bmp = gdi32.CreateCompatibleBitmap(hdc, w, h)
    old = gdi32.SelectObject(mdc, bmp)
    try:
        if not gdi32.BitBlt(mdc, 0, 0, w, h, hdc, 0, 0, SRCCOPY):
            raise RuntimeError('BitBlt failed')
        bi = BITMAPINFOHEADER()
        bi.biSize = ctypes.sizeof(BITMAPINFOHEADER)
        bi.biWidth = w
        bi.biHeight = -h  # top-down rows
        bi.biPlanes = 1
        bi.biBitCount = 32
        buf = ctypes.create_string_buffer(w * h * 4)
        if gdi32.GetDIBits(mdc, bmp, 0, h, buf, ctypes.byref(bi), 0) != h:
            raise RuntimeError('GetDIBits failed')
    finally:
        gdi32.SelectObject(mdc, old)
        gdi32.DeleteObject(bmp)
        gdi32.DeleteDC(mdc)
        user32.ReleaseDC(hwnd, hdc)
    bgra = bytearray(buf.raw)
    rgb = bytearray(w * h * 3)
    rgb[0::3] = bgra[2::4]
    rgb[1::3] = bgra[1::4]
    rgb[2::3] = bgra[0::4]
    return bytes(rgb)


# name -> (virtual key, scan code, extended)
KEYS = {
    'return': (0x0D, 0x1C, False), 'escape': (0x1B, 0x01, False), 'space': (0x20, 0x39, False),
    'up': (0x26, 0x48, True), 'down': (0x28, 0x50, True),
    'left': (0x25, 0x4B, True), 'right': (0x27, 0x4D, True),
    'z': (0x5A, 0x2C, False), 'x': (0x58, 0x2D, False), 'p': (0x50, 0x19, False),
}


def post_key(hwnd, name, down):
    vk, scan, ext = KEYS[name]
    lp = 1 | (scan << 16) | ((1 << 24) if ext else 0)
    if not down:
        lp |= (1 << 30) | (1 << 31)  # previous state down, transition up
    if lp >= 1 << 31:
        lp -= 1 << 32  # LPARAM is a signed 32-bit value
    if not user32.PostMessageW(hwnd, WM_KEYDOWN if down else WM_KEYUP, vk, lp):
        raise RuntimeError('PostMessage failed')


def find_window(title):
    return user32.FindWindowW(None, title)

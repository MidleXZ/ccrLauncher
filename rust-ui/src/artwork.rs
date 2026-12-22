use image::RgbaImage;

unsafe extern "C" {
    fn ccr_scene(src: *const u8, width: usize, height: usize, out: *mut u8, w: usize, h: usize);
}

/// Embedded version covers put their title in the upper 45% of the image.
pub fn scene(source: &RgbaImage, max_width: u32) -> Option<RgbaImage> {
    let (width, height) = source.dimensions();
    let w = width.min(max_width);
    if w == 0 || height == 0 {
        return None;
    }
    let top = (u64::from(height) * 45 / 100) as u32;
    let rows = height - top;
    let h = (u64::from(rows) * u64::from(w) / u64::from(width)).max(1) as u32;
    let mut out = RgbaImage::new(w, h);
    let start = top as usize * width as usize * 4;
    // SAFETY: RgbaImage stores contiguous four-byte pixels. The input slice
    // has width * rows pixels, the fresh output w * h. Both live for the
    // synchronous call, dimensions are nonzero and C++ retains no pointers.
    unsafe {
        ccr_scene(source.as_raw()[start..].as_ptr(), width as usize, rows as usize,
                  out.as_mut_ptr(), w as usize, h as usize);
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgba;

    #[test]
    fn crops_title_and_preserves_alpha() {
        let src = RgbaImage::from_fn(4, 20, |x, y| Rgba([x as u8, y as u8, 15, 128]));
        let out = scene(&src, 4).unwrap();
        assert_eq!(out.dimensions(), (4, 11));
        assert_eq!(out.get_pixel(0, 0), src.get_pixel(0, 9));
        assert_eq!(out.get_pixel(3, 10), src.get_pixel(3, 19));
        assert_eq!(scene(&src, 2).unwrap().dimensions(), (2, 5));
    }

    #[test]
    fn handles_tiny_images() {
        assert!(scene(&RgbaImage::new(0, 1), 4).is_none());
        let src = RgbaImage::from_pixel(1, 1, Rgba([20, 30, 40, 255]));
        assert_eq!(scene(&src, 1440).unwrap(), src);
        assert!(scene(&src, 0).is_none());
    }
}

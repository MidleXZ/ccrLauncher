#include <algorithm>
#include <cstdint>
#include <cstddef>

// Resample just the scene below the release lettering. Pixel centers are
// aligned so a 1:1 copy stays sharp and the outermost samples stay in bounds.
extern "C" void ccr_scene(const std::uint8_t* src, std::size_t width,
                          std::size_t height, std::uint8_t* out,
                          std::size_t w, std::size_t h) noexcept {
    const double sx = double(width) / w;
    const double sy = double(height) / h;
    for (std::size_t y = 0; y < h; ++y) {
        const double fy = std::max(0.0, (y + 0.5) * sy - 0.5);
        const auto y0 = std::size_t(fy);
        const auto y1 = std::min(y0 + 1, height - 1);
        const double v = fy - y0;
        for (std::size_t x = 0; x < w; ++x) {
            const double fx = std::max(0.0, (x + 0.5) * sx - 0.5);
            const auto x0 = std::size_t(fx);
            const auto x1 = std::min(x0 + 1, width - 1);
            const double u = fx - x0;
            for (std::size_t c = 0; c < 4; ++c) {
                auto row = [&](std::size_t r) {
                    auto p = src + 4 * r * width + c;
                    return (1 - u) * p[4 * x0] + u * p[4 * x1];
                };
                *out++ = static_cast<std::uint8_t>((1 - v) * row(y0) + v * row(y1) + 0.5);
            }
        }
    }
}

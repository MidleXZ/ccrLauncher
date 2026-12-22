fn main() {
    println!("cargo:rerun-if-changed=native/artwork.cpp");
    let mut cpp = cc::Build::new();
    cpp.cpp(true).std("c++17").file("native/artwork.cpp");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=native/frame.cpp");
        cpp.file("native/frame.cpp");
        println!("cargo:rustc-link-lib=comctl32");
        println!("cargo:rustc-link-lib=user32");
    }
    cpp.compile("ccr_artwork");
}

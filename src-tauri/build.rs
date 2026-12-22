use std::env;
use std::path::PathBuf;
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=swift/vision_ocr.swift");

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        let out_dir = PathBuf::from(env::var("OUT_DIR").expect("OUT_DIR not set"));
        let bin_path = out_dir.join("toolsku_vision_ocr");
        let module_cache = out_dir.join("swift_module_cache");

        let status = Command::new("swiftc")
            .args([
                "-O",
                "swift/vision_ocr.swift",
                "-framework",
                "Vision",
                "-framework",
                "AppKit",
                "-module-cache-path",
            ])
            .arg(&module_cache)
            .arg("-o")
            .arg(&bin_path)
            .status()
            .expect("Failed to invoke swiftc to compile vision_ocr.swift");

        if !status.success() {
            panic!("swiftc failed to compile swift/vision_ocr.swift");
        }

        println!(
            "cargo:rustc-env=TOOLSKU_VISION_OCR_BIN={}",
            bin_path.display()
        );
    }

    tauri_build::build();
}

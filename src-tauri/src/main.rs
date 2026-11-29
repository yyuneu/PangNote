// 릴리스 빌드에서 콘솔 창이 함께 열리지 않도록 한다.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    pangnote_lib::run();
}

// Đợt 6A: hằng dùng chung cho app/layout.tsx (server) và lib/theme.ts (client).
export const THEME_STORAGE_KEY = 'readora-theme'

// Chạy đồng bộ trong <head> trước khi trình duyệt vẽ trang: đặt data-theme theo lựa chọn đã lưu,
// không có lựa chọn thì theo cài đặt sáng/tối của máy.
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("${THEME_STORAGE_KEY}");var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light")}catch(e){}})()`

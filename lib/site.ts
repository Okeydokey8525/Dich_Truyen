// Đợt 15: địa chỉ chính của web cho canonical, sitemap, robots và Open Graph.
// Mặc định là web thật readora.click; bản thử (dich-truyen-nu.vercel.app) cũng trỏ canonical về đây
// để Google không coi hai nơi là nội dung trùng. Đặt NEXT_PUBLIC_SITE_URL nếu đổi tên miền.
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.readora.click').replace(/\/+$/, '')
export const SITE_NAME = 'Readora'
export const SITE_DESCRIPTION =
  'Đọc manga, manhwa, manhua và dịch tự động sang tiếng Việt ngay trên trang: nhận chữ trong khung thoại, dịch rồi ghép lại vào ảnh.'

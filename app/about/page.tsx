import type { Metadata } from 'next'
import { ExternalLink, Mail, MessageCircle } from 'lucide-react'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'

export const metadata: Metadata = { title: 'Giới thiệu', description: 'Giới thiệu Readora, web đọc và dịch truyện tranh sang tiếng Việt.' }

export default function AboutPage() {
  return (
    <main className="min-h-screen bg-page text-ink">
      <ReadoraHeader />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-20 sm:px-8">
        <article className="mt-8 border-t border-line pt-8 sm:mt-12 sm:pt-10">
          <p className="text-sm font-semibold uppercase tracking-[0.28em] text-accent-fg">Giới thiệu Readora</p>
          <h1 className="mt-3 font-sans text-4xl font-bold tracking-tight sm:text-5xl">Đọc và dịch dễ dàng hơn</h1>
          <p className="mt-5 max-w-3xl text-lg leading-8 text-ink-soft">Readora là nền tảng hỗ trợ đọc và dịch nội dung đa ngôn ngữ sang tiếng Việt, giúp người đọc tiếp cận các tác phẩm và tài liệu nước ngoài tự nhiên, liền mạch và vẫn giữ được ngữ cảnh gốc.</p>
          <div className="mt-12 grid gap-10 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-10">
              <section><h2 className="text-2xl font-bold">Câu chuyện bắt đầu</h2><p className="mt-4 leading-8 text-ink-soft">Ý tưởng về Readora xuất phát từ một trải nghiệm rất quen thuộc: khi đọc nội dung từ nhiều ngôn ngữ khác nhau, bản dịch máy thường làm câu chữ rời rạc, sai ngữ cảnh hoặc mất đi sắc thái vốn có. Việc liên tục chuyển qua lại giữa nhiều công cụ cũng khiến trải nghiệm đọc bị đứt quãng.</p><p className="mt-4 leading-8 text-ink-soft">Vì vậy, Readora được xây dựng như một không gian thống nhất, nơi việc đọc và chuyển ngữ được tích hợp trực tiếp, gọn gàng và phù hợp với nhu cầu thực tế của người đọc.</p></section>
              <section><h2 className="text-2xl font-bold">Readora tập trung vào điều gì?</h2><div className="mt-5 space-y-5 text-ink-soft"><p><strong className="text-ink">Dịch theo ngữ cảnh:</strong> ưu tiên bản dịch rõ ràng, mạch lạc và sát nghĩa thay vì thay thế từng từ rời rạc.</p><p><strong className="text-ink">Trải nghiệm đọc liền mạch:</strong> giao diện tối giản, giảm thao tác thừa để người đọc tập trung vào nội dung.</p><p><strong className="text-ink">Tùy biến linh hoạt:</strong> hỗ trợ điều chỉnh thuật ngữ và cách diễn đạt cho từng thể loại nội dung.</p><p><strong className="text-ink">Tốc độ và ổn định:</strong> liên tục cải thiện luồng xử lý để phản hồi nhanh và đáng tin cậy hơn.</p></div></section>
              <section><h2 className="text-2xl font-bold">Người đứng sau dự án</h2><p className="mt-4 leading-8 text-ink-soft">Readora là một dự án độc lập do tôi và một người cộng sự cùng lên ý tưởng, thiết kế, lập trình và trực tiếp vận hành. Mỗi tính năng đều được nghiên cứu, thử nghiệm và cải tiến dựa trên quá trình sử dụng thực tế hằng ngày.</p></section>
            </div>
            <aside className="h-fit space-y-5 lg:sticky lg:top-6">
              <section className="rounded-2xl border border-line bg-surface p-6"><h2 className="text-xl font-bold">Liên hệ</h2><p className="mt-3 text-sm leading-6 text-ink-soft">Bạn có phản hồi, phát hiện lỗi hoặc đề xuất tính năng mới? Hãy liên hệ với tôi.</p><a href="mailto:tranthanhnguyenviet@gmail.com" className="mt-5 flex items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent-strong-fg transition hover:bg-accent-soft-2"><Mail className="h-5 w-5 shrink-0" /><span className="break-all">tranthanhnguyenviet@gmail.com</span></a><a href="https://discord.gg/vJp54QtZd" target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-3 rounded-xl bg-accent-soft px-4 py-3 text-sm text-accent-strong-fg transition hover:bg-accent-soft-2"><MessageCircle className="h-5 w-5 shrink-0" /><span>Cộng đồng Discord</span><ExternalLink className="ml-auto h-4 w-4 shrink-0" /></a></section>
              <section className="rounded-2xl border border-line bg-surface p-6"><h2 className="text-xl font-bold">Tuyên bố miễn trừ</h2><p className="mt-3 text-sm leading-7 text-ink-soft">Readora là công cụ kỹ thuật hỗ trợ hiển thị và chuyển ngữ nhằm phục vụ mục đích đọc, tham khảo và tiếp cận thông tin đa ngôn ngữ. Mọi quyền sở hữu trí tuệ đối với nội dung gốc thuộc về tác giả và đơn vị phát hành tương ứng.</p></section>
            </aside>
          </div>
        </article>
      </div>
    </main>
  )
}

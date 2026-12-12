'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, Heart, Languages, QrCode, Server, ShieldCheck, Sparkles } from 'lucide-react'
import ReadoraHeader from '../../components/ReadoraHeaderWithSources'

// Đợt 9A: làm lại trang Ủng hộ theo kiểu thẻ của trang chủ (màu theo vai trò, sáng/tối đều đọc được).
// Luồng thanh toán giữ nguyên: POST /api/payos/create-link → chuyển sang trang PayOS.
const amounts = [10000, 20000, 50000, 100000, 200000, 500000]
const MIN_AMOUNT = 1000 // khớp kiểm tra ở /api/payos/create-link

const USES = [
  { icon: Server, title: 'Máy chủ và băng thông', text: 'Giữ web, proxy ảnh và bộ nhớ đệm bản dịch chạy ổn định.' },
  { icon: Languages, title: 'Dịch tốt hơn', text: 'Thử mô hình OCR và dịch mới để chữ dịch đúng và đẹp hơn.' },
  { icon: Sparkles, title: 'Miễn phí cho mọi người', text: 'Giữ Readora miễn phí, không cần tài khoản, không giới hạn số chương.' },
]

const formatVnd = (value: number) => `${value.toLocaleString('vi-VN')}đ`

export default function SupportPage() {
  const [amount, setAmount] = useState(50000)
  const [donorName, setDonorName] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const validAmount = Number.isInteger(amount) && amount >= MIN_AMOUNT

  const createPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!validAmount) { setError(`Số tiền tối thiểu là ${formatVnd(MIN_AMOUNT)}.`); return }
    setError('')
    setLoading(true)
    try {
      const response = await fetch('/api/payos/create-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, donorName, note }),
      })
      const data = await response.json()
      if (!response.ok || typeof data.checkoutUrl !== 'string') throw new Error(data.error || 'Không thể tạo liên kết ủng hộ.')
      window.location.assign(data.checkoutUrl)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không thể tạo liên kết ủng hộ.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="min-h-screen bg-page text-ink">
      <ReadoraHeader sticky />
      <div className="mx-auto w-full max-w-[1100px] px-4 pb-20 pt-6 sm:px-8 sm:pt-10">
        <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-accent-fg"><ArrowLeft className="h-4 w-4" aria-hidden />Trang chủ</Link>

        <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <section className="rounded-2xl border border-line bg-surface p-6 sm:p-8">
            <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-accent-soft text-accent-fg"><Heart className="h-6 w-6" aria-hidden /></span>
            <h1 className="mt-5 text-2xl font-bold tracking-tight sm:text-3xl">Ủng hộ Readora</h1>
            <p className="mt-3 leading-7 text-ink-soft">Readora miễn phí cho mọi người. Nếu bạn thấy web có ích, một khoản ủng hộ nhỏ giúp nhóm duy trì máy chủ và tiếp tục cải thiện phần quét, dịch truyện.</p>
            <ul className="mt-6 space-y-3">
              {USES.map(({ icon: Icon, title, text }) => <li key={title} className="flex gap-3 rounded-xl bg-surface-2 p-3.5">
                <Icon className="mt-0.5 h-5 w-5 shrink-0 text-accent-fg" aria-hidden />
                <div><p className="text-sm font-bold text-ink">{title}</p><p className="mt-0.5 text-sm leading-6 text-muted">{text}</p></div>
              </li>)}
            </ul>
          </section>

          <form onSubmit={createPayment} className="rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8">
            <h2 className="text-lg font-bold">Chọn số tiền</h2>
            <div className="mt-4 grid grid-cols-3 gap-2">
              {amounts.map((value) => <button key={value} type="button" aria-pressed={amount === value} onClick={() => { setAmount(value); setError('') }}
                className={`rounded-xl border px-2 py-3 text-sm font-bold transition ${amount === value ? 'border-accent bg-accent text-white' : 'border-line bg-surface-2 text-ink-2 hover:border-accent-line hover:text-accent-fg'}`}>{formatVnd(value)}</button>)}
            </div>
            <label htmlFor="support-amount" className="mt-5 block text-sm font-semibold text-ink-2">Hoặc nhập số khác</label>
            <div className="mt-2 flex items-center rounded-xl border border-line-strong bg-surface-2 px-4 focus-within:border-accent">
              <input id="support-amount" type="number" inputMode="numeric" min={MIN_AMOUNT} step={1000} value={Number.isFinite(amount) ? amount : ''} onChange={(event) => { setAmount(event.target.valueAsNumber); setError('') }} className="min-w-0 flex-1 bg-transparent py-3 text-lg font-bold text-ink outline-none" required />
              <span className="text-sm font-bold text-muted">VND</span>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-2 block text-sm font-semibold text-ink-2" htmlFor="support-name">Tên hiển thị <span className="font-normal text-muted">(không bắt buộc)</span></label>
                <input id="support-name" value={donorName} onChange={(event) => setDonorName(event.target.value)} maxLength={50} className="w-full rounded-xl border border-line-strong bg-surface-2 px-4 py-3 text-sm text-ink outline-none placeholder:text-muted-2 focus:border-accent" placeholder="Tên của bạn" />
              </div>
              <div>
                <label className="mb-2 block text-sm font-semibold text-ink-2" htmlFor="support-note">Lời nhắn <span className="font-normal text-muted">(≤ 25 ký tự)</span></label>
                <input id="support-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={25} className="w-full rounded-xl border border-line-strong bg-surface-2 px-4 py-3 text-sm text-ink outline-none placeholder:text-muted-2 focus:border-accent" placeholder="Cảm ơn Readora!" />
              </div>
            </div>

            {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200">{error}</p>}
            <button type="submit" disabled={loading || !validAmount} className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3.5 font-bold text-white transition hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60">
              {loading ? 'Đang tạo mã thanh toán...' : validAmount ? `Ủng hộ ${formatVnd(amount)}` : 'Nhập số tiền'}<ArrowRight className="h-5 w-5" aria-hidden />
            </button>
            <div className="mt-5 grid gap-2 text-sm text-muted sm:grid-cols-2">
              <p className="flex items-center gap-2"><QrCode className="h-4 w-4 shrink-0 text-accent-fg" aria-hidden />Quét mã QR ngân hàng qua PayOS</p>
              <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 shrink-0 text-accent-fg" aria-hidden />Không cần tạo tài khoản</p>
            </div>
          </form>
        </div>
      </div>
    </main>
  )
}

'use client'

import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, Grid2X2, ShieldCheck } from 'lucide-react'
import ReadoraHeader from '../../components/ReadoraHeaderWithSources'

const amounts = [10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000]

export default function SupportPage() {
  const [amount, setAmount] = useState(50000)
  const [donorName, setDonorName] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const createPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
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
    <main className="min-h-screen bg-[#151515] text-zinc-100">
      <ReadoraHeader sticky />
      <div className="relative mx-auto w-full max-w-[1440px] px-4 pt-6 pb-20 sm:px-8">
        <section className="mt-2 grid overflow-hidden bg-[#151515] sm:grid-cols-[0.9fr_1.3fr]">
          <div className="flex flex-col justify-between border-b border-zinc-800 p-7 sm:border-b-0 sm:border-r sm:p-9">
            <div>
              <p className="text-xs font-bold tracking-[0.25em] text-[#9a94ed]">READORA</p>
              <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">Ủng hộ Readora</h1>
              <p className="mt-4 max-w-sm leading-6 text-zinc-400">Cảm ơn bạn đã ủng hộ Readora. Mỗi khoản đóng góp giúp duy trì máy chủ và tiếp tục phát triển công cụ đọc, quét và dịch truyện.</p>
              <div className="mt-6 space-y-2">
                <div className="flex items-center gap-3 rounded-lg bg-[#29292f] px-3 py-2 text-sm text-zinc-300"><Grid2X2 className="h-4 w-4 text-[#9a94ed]" />Chuyển khoản QR tự động qua PayOS</div>
                <div className="flex items-center gap-3 rounded-lg bg-[#29292f] px-3 py-2 text-sm text-zinc-300"><ShieldCheck className="h-4 w-4 text-[#9a94ed]" />Không cần tạo tài khoản</div>
              </div>
            </div>
            <Link href="/" className="mt-8 text-sm text-zinc-400 hover:text-white">←&nbsp; Quay về trang chủ</Link>
          </div>

          <form onSubmit={createPayment} className="p-7 sm:p-9">
            <div className="flex items-center justify-between"><label className="text-sm font-bold uppercase tracking-wide text-zinc-300" htmlFor="support-amount">Chọn số tiền</label><span className="text-xs text-zinc-500">VND</span></div>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">{amounts.map((value) => <button key={value} type="button" onClick={() => setAmount(value)} className={`rounded-lg border px-2 py-2.5 text-sm font-semibold transition ${amount === value ? 'border-[#8d89d8] bg-[#8b84d8] text-[#171717]' : 'border-zinc-800 bg-[#151517] text-zinc-300 hover:border-zinc-600'}`}>{value.toLocaleString('vi-VN')}đ</button>)}</div>
            <div className="mt-3 flex items-center rounded-lg border border-zinc-800 bg-[#151517] px-3"><input id="support-amount" type="number" min={1000} step={1000} value={amount} onChange={(event) => setAmount(Number(event.target.value))} className="min-w-0 flex-1 bg-transparent py-3 text-lg font-bold text-white outline-none" required /><span className="rounded bg-[#29292f] px-2 py-1 text-xs font-bold text-zinc-400">VND</span></div>
            <div className="mt-5 grid gap-3 sm:grid-cols-2"><div><label className="mb-2 block text-xs font-semibold text-zinc-300" htmlFor="support-name">Tên hiển thị <span className="font-normal text-zinc-500">(không bắt buộc)</span></label><input id="support-name" value={donorName} onChange={(event) => setDonorName(event.target.value)} maxLength={50} className="w-full rounded-lg border border-zinc-800 bg-[#151517] px-3 py-3 text-sm text-white outline-none focus:border-[#8d89d8]" placeholder="Tên của bạn" /></div><div><label className="mb-2 block text-xs font-semibold text-zinc-300" htmlFor="support-note">Lời nhắn <span className="font-normal text-zinc-500">(không bắt buộc)</span></label><input id="support-note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={25} className="w-full rounded-lg border border-zinc-800 bg-[#151517] px-3 py-3 text-sm text-white outline-none focus:border-[#8d89d8]" placeholder="Cảm ơn Readora!" /></div></div>
            {error && <p role="alert" className="mt-4 rounded-lg border border-red-900 bg-red-950/40 px-4 py-3 text-sm text-red-200">{error}</p>}
            <button type="submit" disabled={loading} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-[#8b84d8] px-4 py-3.5 font-bold text-[#171717] transition hover:bg-[#a19be9] disabled:cursor-wait disabled:opacity-60">{loading ? 'Đang tạo mã thanh toán...' : `Ủng hộ ${amount.toLocaleString('vi-VN')}đ qua PayOS`}<ArrowRight className="h-5 w-5" /></button>
          </form>
        </section>
      </div>
    </main>
  )
}

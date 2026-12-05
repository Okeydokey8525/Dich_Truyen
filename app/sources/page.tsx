import { ExternalLink } from 'lucide-react'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'

const sources = [
  { name: 'MangaDex', domain: 'mangadex.org', url: 'https://mangadex.org/', description: 'Nguồn dữ liệu truyện, chapter và ảnh truyện chính của Readora.' },
  { name: 'Rawkuma', domain: 'rawkuma.net', url: 'https://rawkuma.net/', description: 'Nguồn tìm kiếm và đọc truyện bổ sung được Readora hỗ trợ.' },
]

export default function SourcesPage() {
  return (
    <main className="min-h-screen bg-[#151515] text-zinc-100">
      <ReadoraHeader />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-20 sm:px-8">
        <section className="mt-8 border-t border-zinc-800 pt-8 sm:mt-12 sm:pt-10">
          <p className="text-sm font-semibold uppercase tracking-[0.28em] text-[#8d89d8]">Readora</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight sm:text-5xl">Nguồn</h1>
          <p className="mt-4 max-w-2xl text-zinc-400">Các trang web cung cấp dữ liệu được sử dụng trong Readora.</p>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {sources.map((source) => (
              <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="group flex items-start gap-5 rounded-2xl bg-[#1d1d1f] p-6 transition hover:bg-[#242428]">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-[#292749]"><img src={`https://www.google.com/s2/favicons?domain=${source.domain}&sz=128`} alt={`${source.name} logo`} className="h-10 w-10" /></div>
                <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="text-xl font-bold group-hover:text-[#b8b6e9]">{source.name}</h2><ExternalLink className="h-4 w-4 text-zinc-500" /></div><p className="mt-2 text-sm leading-6 text-zinc-400">{source.description}</p><p className="mt-3 text-sm text-[#8d89d8]">{source.domain}</p></div>
              </a>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}

import type { Metadata } from 'next'
export const metadata: Metadata = { title: 'Chính sách riêng tư', description: 'Readora thu thập và dùng dữ liệu của bạn như thế nào.' }

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-page px-6 py-16 text-ink">
      <div className="mx-auto max-w-3xl">
        <h1 className="mb-8 text-4xl font-extrabold">
          Privacy Policy
        </h1>

        <div className="space-y-6 text-ink-2 leading-8">
          <p>
            Readora respects your privacy.
          </p>

          <p>
            Images uploaded to Readora are processed only
            for translation and editing features.
          </p>

          <p>
            We do not permanently store uploaded images on
            our servers.
          </p>

          <p>
            This website may use cookies and analytics
            services such as Google Analytics to improve
            user experience and website performance.
          </p>

          <p>
            Third-party services like Google AdSense may
            use cookies for personalized advertising in
            the future.
          </p>

          <p>
            By using Readora, you agree to this privacy
            policy.
          </p>

          <div className="pt-6 text-sm text-muted">
            Contact: tranthanhnguyenviet@gmail.com
          </div>
        </div>
      </div>
    </main>
  )
}
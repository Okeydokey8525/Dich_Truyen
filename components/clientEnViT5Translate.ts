import { pipeline } from '@huggingface/transformers';

const MODEL_ID = 'huuquyet/envit5-translation';

type TranslationPipeline = (text: string, options?: Record<string, unknown>) => Promise<
  Array<{ translation_text?: string; generated_text?: string } | string>
>;

let translatorPromise: Promise<TranslationPipeline> | null = null;

const getTranslator = () => {
  if (!translatorPromise) {
    translatorPromise = pipeline('translation', MODEL_ID, {
      device: 'wasm',
      dtype: 'fp32',
    } as never) as unknown as Promise<TranslationPipeline>;
    translatorPromise.catch(() => {
      translatorPromise = null;
    });
  }
  return translatorPromise;
};

export async function translateWithEnViT5(text: string) {
  const translator = await getTranslator();
  const output = await translator(text.trim(), {
    max_new_tokens: 256,
    num_beams: 2,
    no_repeat_ngram_size: 3,
    repetition_penalty: 1.05,
  });
  const first = output[0];
  const translated = (typeof first === 'string'
    ? first
    : first?.translation_text || first?.generated_text || '').trim();
  if (!translated) throw new Error('EnViT5 không trả về bản dịch');
  return translated;
}

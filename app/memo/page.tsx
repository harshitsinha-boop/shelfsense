import { emailLive } from '@/lib/integrations/env';
import { buildMemo, memoNarrative, memoText, memoWaLink } from '@/lib/memo';
import { MemoClient } from './MemoClient';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Weekly memo' };

export default async function MemoPage() {
  const memo = await buildMemo();
  const { data, meta } = await memoNarrative(memo);
  return <MemoClient memo={memo} narrative={data} meta={meta} text={memoText(memo, data)} wa={memoWaLink(memo, data)} liveEmail={emailLive()} />;
}

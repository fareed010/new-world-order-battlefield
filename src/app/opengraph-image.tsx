import { ImageResponse } from 'next/og';
import { PLAYABLE_COUNT_WORD, PLAYABLE_NATIONS_NOUN } from '@/lib/playableCount';

export const alt = `New World Order Battlefield: ${PLAYABLE_COUNT_WORD.toLowerCase()} ${PLAYABLE_NATIONS_NOUN}, one world at war.`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** Link preview for every route (invite links included): a static card, rendered at build time. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#07090c',
          color: '#e2e8f0',
        }}
      >
        <div
          style={{
            width: 120,
            height: 120,
            display: 'flex',
            transform: 'rotate(45deg)',
            border: '10px solid #f2b544',
            background: 'rgba(242, 181, 68, 0.15)',
            marginBottom: 56,
          }}
        />
        <div style={{ display: 'flex', fontSize: 92, fontWeight: 800, letterSpacing: 8, color: '#f8fafc' }}>NEW WORLD ORDER</div>
        <div style={{ display: 'flex', fontSize: 64, fontWeight: 800, letterSpacing: 22, color: '#f2b544' }}>BATTLEFIELD</div>
        <div style={{ display: 'flex', marginTop: 24, fontSize: 36, letterSpacing: 4, color: '#e2e8f0' }}>{`${PLAYABLE_COUNT_WORD} ${PLAYABLE_NATIONS_NOUN}. One world at war.`}</div>
      </div>
    ),
    size,
  );
}

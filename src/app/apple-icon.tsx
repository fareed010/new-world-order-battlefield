import { ImageResponse } from 'next/og';

export const size = { width: 180, height: 180 };
export const contentType = 'image/png';

/** Home-screen icon (iOS / Android "Add to Home Screen"): the amber diamond of the wordmark. */
export default function AppleIcon() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#04070b' }}>
        <div
          style={{
            width: 84,
            height: 84,
            display: 'flex',
            transform: 'rotate(45deg)',
            border: '10px solid #f2b544',
            background: 'rgba(242, 181, 68, 0.15)',
          }}
        />
      </div>
    ),
    size,
  );
}

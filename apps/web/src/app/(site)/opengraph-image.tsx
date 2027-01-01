import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  RELEASE_STAGE,
  withStage,
} from '@corelive/desktop-contract/release-stage'
import { ImageResponse } from 'next/og'

export const alt = `${withStage('CoreLive')}, the done notepad for Mac. A finished line, Water the plants, and a week of days in five warm colors.`
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/** The five heatmap levels of the Default theme in light, as the image renderer reads no OKLCH. */
const DAY_COLORS = ['#f5f1ec', '#f3d6af', '#e5ab66', '#cc7722', '#bb4717']

/** Levels of the seven days in the picture. The week is made up. */
const WEEK = [1, 3, 2, 0, 4, 2, 3]

/** Picture that a message or a post shows next to a link to a public page. */
export default async function SharedLinkPicture() {
  const icon = await readFile(
    join(process.cwd(), 'src/app/(site)/_components/app-icon.png'),
    'base64',
  )
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 80,
        background: '#ffffff',
        color: '#0a0a0a',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 24,
          fontSize: 40,
          fontWeight: 600,
        }}
      >
        <img
          src={`data:image/png;base64,${icon}`}
          alt=""
          width={72}
          height={72}
        />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
          CoreLive
          {RELEASE_STAGE ? (
            <span style={{ fontSize: 32, fontWeight: 400, color: '#737373' }}>
              {RELEASE_STAGE}
            </span>
          ) : null}
        </div>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            fontSize: 92,
            letterSpacing: -3,
          }}
        >
          <svg
            viewBox="0 0 16 16"
            width={92}
            height={92}
            fill="none"
            stroke="#737373"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ marginRight: 26 }}
          >
            <path d="M3 8.5 6.5 12 13 4.5" />
          </svg>
          <span style={{ textDecoration: 'line-through' }}>
            Water the plants
          </span>
        </div>
        <div style={{ display: 'flex', fontSize: 40, color: '#525252' }}>
          The done notepad for Mac
        </div>
      </div>
      <div style={{ display: 'flex', gap: 12 }}>
        {WEEK.map((level, day) => (
          <div
            key={day}
            style={{
              width: 64,
              height: 64,
              borderRadius: 14,
              background: DAY_COLORS[level],
            }}
          />
        ))}
      </div>
    </div>,
    size,
  )
}

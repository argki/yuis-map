import { Box } from '@mui/material';

/**
 * クリスマス仕様の軽量インライン SVG 装飾コンポーネント群。
 * 地図やボタンのタップ操作・スクリーンリーダー読み上げを妨げないよう、
 * すべての装飾要素に pointerEvents: 'none' と aria-hidden="true" を付与する。
 */

interface SnowflakeSpec {
  readonly left: string;
  readonly size: number;
  readonly duration: string;
  readonly delay: string;
  readonly opacity: number;
  readonly drift: string;
}

// 画面全体を覆わず上品に舞う控えめな雪の粒（パフォーマンス重視で 16 粒に絞る）
const SNOWFLAKES: readonly SnowflakeSpec[] = [
  { left: '4%', size: 7, duration: '14s', delay: '-2s', opacity: 0.72, drift: '14px' },
  { left: '11%', size: 10, duration: '18s', delay: '-9s', opacity: 0.58, drift: '-18px' },
  { left: '19%', size: 6, duration: '12s', delay: '-4s', opacity: 0.76, drift: '10px' },
  { left: '27%', size: 12, duration: '21s', delay: '-14s', opacity: 0.5, drift: '-12px' },
  { left: '34%', size: 7, duration: '15s', delay: '-6s', opacity: 0.68, drift: '16px' },
  { left: '42%', size: 9, duration: '17s', delay: '-11s', opacity: 0.6, drift: '-14px' },
  { left: '50%', size: 6, duration: '13s', delay: '-1s', opacity: 0.7, drift: '12px' },
  { left: '58%', size: 11, duration: '19s', delay: '-8s', opacity: 0.55, drift: '-16px' },
  { left: '66%', size: 7, duration: '14s', delay: '-5s', opacity: 0.72, drift: '18px' },
  { left: '73%', size: 10, duration: '16s', delay: '-12s', opacity: 0.62, drift: '-10px' },
  { left: '81%', size: 6, duration: '12.5s', delay: '-3s', opacity: 0.74, drift: '14px' },
  { left: '88%', size: 12, duration: '22s', delay: '-16s', opacity: 0.52, drift: '-18px' },
  { left: '94%', size: 7, duration: '15.5s', delay: '-7s', opacity: 0.66, drift: '-12px' },
  { left: '23%', size: 8, duration: '20s', delay: '-17s', opacity: 0.48, drift: '20px' },
  { left: '62%', size: 8, duration: '18.5s', delay: '-15s', opacity: 0.52, drift: '12px' },
  { left: '47%', size: 11, duration: '23s', delay: '-19s', opacity: 0.46, drift: '-14px' },
];

/**
 * 検索バー右上にちょこんと乗せる北欧風サンタ帽の SVG アイコン。
 */
export function SantaHatAccent() {
  return (
    <Box
      aria-hidden="true"
      sx={{
        position: 'absolute',
        top: { xs: -12, sm: -15 },
        right: { xs: -4, sm: -7 },
        width: { xs: 36, sm: 42 },
        height: { xs: 29, sm: 34 },
        pointerEvents: 'none',
        transform: 'rotate(16deg)',
        filter: 'drop-shadow(0 2px 3px rgba(20, 61, 45, 0.24))',
        zIndex: 2,
      }}
    >
      <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
        <title>サンタ帽の装飾</title>
        {/* 帽子の本体（落ち着いたクランベリーレッド） */}
        <path
          d="M7 22C9 10 18 4 28 8C31 9.2 33.5 11.5 35 14L27 16C25 13.5 22 12.8 19 14C21.5 16.2 24 19 25 22H7Z"
          fill="#a62c37"
        />
        {/* 立体感のハイライト */}
        <path
          d="M10.5 20.5C12.2 12.8 17.8 8 24.5 9.6C19.6 10.6 15.8 14.4 14.5 20.5H10.5Z"
          fill="#c24550"
          opacity="0.55"
        />
        {/* 先端のポンポン */}
        <circle cx="35.2" cy="15.2" r="3.6" fill="#fffdf9" stroke="#e8dfd0" strokeWidth="1" />
        {/* クリーム色のふわふわファー縁 */}
        <rect
          x="4.5"
          y="20.5"
          width="23.5"
          height="6.8"
          rx="3.4"
          fill="#fffdf9"
          stroke="#e8dfd0"
          strokeWidth="1"
        />
      </svg>
    </Box>
  );
}

/**
 * ピーキングバーやヘッダーに添える小さな北欧風クリスマスツリー SVG。
 */
export function MiniChristmasTree({ size = 22 }: { readonly size?: number }) {
  return (
    <Box
      aria-hidden="true"
      component="span"
      sx={{
        display: 'inline-flex',
        width: size,
        height: size,
        flexShrink: 0,
        pointerEvents: 'none',
      }}
    >
      <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
        <title>クリスマスツリーの装飾</title>
        {/* 幹 */}
        <rect x="12" y="22.5" width="4" height="3.5" rx="0.8" fill="#7a5438" />
        {/* モミの木 3 段シルエット */}
        <path d="M14 5L22.5 15.5H19L23.5 22.5H4.5L9 15.5H5.5L14 5Z" fill="#1f5c45" />
        <path d="M14 5L20 12.5H8L14 5Z" fill="#297357" />
        {/* トップスター（シャンパンゴールド） */}
        <path
          d="M14 1.6L15.1 4L17.6 4.3L15.7 6L16.2 8.4L14 7.1L11.8 8.4L12.3 6L10.4 4.3L12.9 4L14 1.6Z"
          fill="#d4af5f"
        />
        {/* さりげないオーナメント玉 */}
        <circle cx="11.5" cy="14" r="1.2" fill="#f3d68d" />
        <circle cx="16.2" cy="16.8" r="1.3" fill="#a62c37" />
        <circle cx="10.2" cy="19.6" r="1.25" fill="#d9535f" />
        <circle cx="17.8" cy="20.1" r="1.15" fill="#f3d68d" />
      </svg>
    </Box>
  );
}

/**
 * ボトムシート / ピーキングバー上部に引く繊細なシャンパンゴールドのガーランド風ライン。
 */
export function GarlandTopBorder() {
  return (
    <Box
      aria-hidden="true"
      sx={{
        position: 'absolute',
        top: 0,
        left: 20,
        right: 20,
        height: 3,
        borderRadius: 999,
        background:
          'linear-gradient(90deg, rgba(31,92,69,0) 0%, #1f5c45 18%, #d4af5f 50%, #a62c37 82%, rgba(166,44,55,0) 100%)',
        opacity: 0.85,
        pointerEvents: 'none',
      }}
    />
  );
}

/**
 * 画面全体の最背面に重ねる上品なクリスマス雰囲気オーバーレイ。
 * 1. ゆっくり舞い降りる雪の粒
 * 2. 画面上方を控えめに横切るサンタのソリとトナカイのシャンパンゴールドシルエット
 * 3. 左下のピーキングバー直上にそっと佇むクリスマスツリーとミニギフトボックスのシルエット
 */
export function ChristmasAmbientOverlay() {
  return (
    <Box
      aria-hidden="true"
      sx={{
        position: 'fixed',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex: 1020,
      }}
    >
      {/* ゆっくり舞う雪の結晶・スノーフレイク */}
      {SNOWFLAKES.map((flake) => (
        <Box
          key={`${flake.left}-${flake.delay}`}
          className="christmas-snowflake"
          sx={{
            position: 'absolute',
            top: -18,
            left: flake.left,
            width: flake.size,
            height: flake.size,
            borderRadius: '50%',
            background:
              'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(255,253,249,0.55) 65%, rgba(255,255,255,0) 100%)',
            boxShadow: '0 0 6px rgba(255, 255, 255, 0.65)',
            opacity: flake.opacity,
            animationDuration: flake.duration,
            animationDelay: flake.delay,
            ['--snow-drift' as string]: flake.drift,
          }}
        />
      ))}

      {/* 画面上方を静かに横切るサンタとトナカイのソリ（繊細なシャンパンゴールドシルエット） */}
      <Box
        className="christmas-sleigh"
        sx={{
          position: 'fixed',
          top: 'calc(env(safe-area-inset-top, 0px) + 122px)',
          left: 0,
          width: 112,
          height: 36,
          opacity: 0.72,
          filter: 'drop-shadow(0 1px 2px rgba(255, 253, 249, 0.9))',
        }}
      >
        <svg viewBox="0 0 140 44" width="100%" height="100%" fill="none" role="img">
          <title>サンタとトナカイのソリの装飾</title>
          {/* きらめく光の軌跡 */}
          <path
            d="M4 31C14 29 24 31 32 30"
            stroke="#d4af5f"
            strokeWidth="1.3"
            strokeDasharray="2 3"
          />
          {/* ソリのランナー */}
          <path
            d="M30 33H55C59 33 61 30 60 27"
            stroke="#9e7a33"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* ソリ本体（クランベリーレッド） */}
          <path
            d="M32 23H44L47 29H57C58 29 59 27 59 25H61C62 29 59 32 54 32H34C32 32 31 28 32 23Z"
            fill="#a62c37"
          />
          {/* サンタさんのシルエット */}
          <circle cx="40.5" cy="18" r="3" fill="#fffdf9" stroke="#d8cfc0" strokeWidth="0.6" />
          <path d="M37.5 16.5C38.5 12 43 12 44 16.5H37.5Z" fill="#a62c37" />
          <circle cx="45" cy="13.8" r="1.2" fill="#fffdf9" />
          <path d="M36 23C36 19.5 44 19.5 44 23H36Z" fill="#a62c37" />
          {/* 手綱 */}
          <path d="M45 21C58 24 72 23 88 21" stroke="#b88b3a" strokeWidth="1" />
          {/* トナカイ 1（後ろ） */}
          <g fill="#7d5c3b">
            <ellipse cx="86" cy="24" rx="7" ry="3.2" />
            <circle cx="93.5" cy="19.5" r="2.2" />
            <path d="M90 23L92.5 19.5L94 21L91.5 24Z" />
            <path
              d="M81 26L78 32M84 26L83 32M89 26L92 31M91 25L95 29"
              stroke="#7d5c3b"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M93.5 17.5L95.5 13M94.5 15L97 14.5"
              stroke="#7d5c3b"
              strokeWidth="1"
              strokeLinecap="round"
            />
          </g>
          {/* トナカイ 2（先頭） */}
          <g fill="#6d4f32">
            <ellipse cx="114" cy="22" rx="7.2" ry="3.2" />
            <circle cx="121.8" cy="17.5" r="2.3" />
            <path d="M118 21L120.8 17.5L122.2 19L119.5 22Z" />
            <path
              d="M109 24L106 30M112 24L111 30M117 24L120 29M119 23L123 27"
              stroke="#6d4f32"
              strokeWidth="1.5"
              strokeLinecap="round"
            />
            <path
              d="M121.8 15.5L124 11M122.8 13L125.5 12.5"
              stroke="#6d4f32"
              strokeWidth="1"
              strokeLinecap="round"
            />
          </g>
          {/* 先頭トナカイのほんのり赤い鼻 */}
          <circle cx="124.2" cy="17.7" r="1.05" fill="#c73642" />
          {/* 手綱（後ろ→先頭） */}
          <path d="M94 20.5C102 22 108 21 116 19" stroke="#b88b3a" strokeWidth="1" />
        </svg>
      </Box>

      {/* 左下ピーキングバー直上の北欧風クリスマスツリー & プレゼントボックス（帰属表示と重ならない位置に配置） */}
      <Box
        sx={{
          position: 'fixed',
          left: { xs: 10, sm: 24 },
          bottom: {
            xs: 'calc(env(safe-area-inset-bottom, 0px) + 86px)',
            sm: 'calc(env(safe-area-inset-bottom, 0px) + 64px)',
          },
          width: { xs: 62, sm: 84 },
          height: { xs: 62, sm: 84 },
          opacity: 0.92,
          filter: 'drop-shadow(0 2px 5px rgba(20, 61, 45, 0.22))',
        }}
      >
        <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
          <title>クリスマスツリーとプレゼント箱の装飾</title>
          {/* 背後の小さなサブツリー */}
          <path d="M58 28L71 50H65L74 70H42L51 50H45L58 28Z" fill="#2d6e54" />
          <rect x="55.5" y="70" width="5" height="6" rx="1" fill="#7a5438" />
          <circle cx="58" cy="25" r="2.2" fill="#d4af5f" />
          {/* メインのクリスマスツリー */}
          <rect x="27" y="66" width="8" height="11" rx="1.2" fill="#6b4930" />
          <path d="M31 12L49 38H41L53 56H44L56 68H6L18 56H9L21 38H13L31 12Z" fill="#1f5c45" />
          <path d="M31 12L42 29H20L31 12Z" fill="#2a7558" />
          {/* トップスター */}
          <path
            d="M31 3L33.2 8.2L38.8 8.7L34.6 12.2L35.9 17.6L31 14.7L26.1 17.6L27.4 12.2L23.2 8.7L28.8 8.2L31 3Z"
            fill="#d4af5f"
          />
          {/* オーナメントガーランド */}
          <path d="M21 33Q31 38 41 33" stroke="#e8c87b" strokeWidth="1.2" fill="none" />
          <path d="M16 50Q31 57 46 50" stroke="#e8c87b" strokeWidth="1.2" fill="none" />
          <circle cx="24" cy="36" r="2.1" fill="#a62c37" />
          <circle cx="37" cy="34" r="2" fill="#f3d68d" />
          <circle cx="22" cy="52" r="2.2" fill="#f3d68d" />
          <circle cx="34" cy="54" r="2.3" fill="#a62c37" />
          <circle cx="42" cy="61" r="2.1" fill="#f3d68d" />
          <circle cx="17" cy="62" r="2" fill="#c94b57" />
          {/* ミニギフトボックス（クランベリー×ゴールドリボン） */}
          <rect x="44" y="64" width="16" height="13" rx="1.6" fill="#a62c37" />
          <rect x="50.5" y="64" width="3" height="13" fill="#f3d68d" />
          <rect x="44" y="69" width="16" height="2.6" fill="#f3d68d" />
          <path
            d="M52 64C49 60 45.5 60 47 64M52 64C55 60 58.5 60 57 64"
            stroke="#f3d68d"
            strokeWidth="1.6"
            fill="none"
          />
          {/* ミニギフトボックス（アイボリー×フォレストグリーンリボン） */}
          <rect
            x="10"
            y="68"
            width="12"
            height="9"
            rx="1.3"
            fill="#fffdf9"
            stroke="#e2d7c5"
            strokeWidth="0.9"
          />
          <rect x="15" y="68" width="2.2" height="9" fill="#1f5c45" />
          <rect x="10" y="71.5" width="12" height="2" fill="#1f5c45" />
        </svg>
      </Box>
    </Box>
  );
}

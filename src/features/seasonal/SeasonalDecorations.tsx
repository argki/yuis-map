import { Box } from '@mui/material';
import { getSeasonalVisualSpec, type SeasonalEvent } from '../../theme/seasonalTheme.js';

/**
 * 季節イベント・記念日限定の軽量インライン SVG 装飾コンポーネント群。
 * 地図やボタンのタップ操作・スクリーンリーダー読み上げを妨げないよう、
 * すべての装飾要素に pointerEvents: 'none' と aria-hidden="true" を付与する。
 */

interface ParticleSpec {
  readonly left: string;
  readonly size: number;
  readonly duration: string;
  readonly delay: string;
  readonly opacity: number;
  readonly drift: string;
  readonly color?: string;
}

const FALLING_PARTICLES: readonly ParticleSpec[] = [
  { left: '4%', size: 7, duration: '14s', delay: '-2s', opacity: 0.72, drift: '14px' },
  { left: '11%', size: 10, duration: '18s', delay: '-9s', opacity: 0.58, drift: '-18px' },
  { left: '19%', size: 6, duration: '12s', delay: '-4s', opacity: 0.76, drift: '10px' },
  { left: '27%', size: 11, duration: '21s', delay: '-14s', opacity: 0.52, drift: '-12px' },
  { left: '34%', size: 7, duration: '15s', delay: '-6s', opacity: 0.68, drift: '16px' },
  { left: '42%', size: 9, duration: '17s', delay: '-11s', opacity: 0.6, drift: '-14px' },
  { left: '50%', size: 6, duration: '13s', delay: '-1s', opacity: 0.7, drift: '12px' },
  { left: '58%', size: 10, duration: '19s', delay: '-8s', opacity: 0.55, drift: '-16px' },
  { left: '66%', size: 7, duration: '14s', delay: '-5s', opacity: 0.72, drift: '18px' },
  { left: '73%', size: 9, duration: '16s', delay: '-12s', opacity: 0.62, drift: '-10px' },
  { left: '81%', size: 6, duration: '12.5s', delay: '-3s', opacity: 0.74, drift: '14px' },
  { left: '88%', size: 11, duration: '22s', delay: '-16s', opacity: 0.52, drift: '-18px' },
  { left: '94%', size: 7, duration: '15.5s', delay: '-7s', opacity: 0.66, drift: '-12px' },
  { left: '23%', size: 8, duration: '20s', delay: '-17s', opacity: 0.5, drift: '20px' },
  { left: '62%', size: 8, duration: '18.5s', delay: '-15s', opacity: 0.52, drift: '12px' },
  { left: '47%', size: 10, duration: '23s', delay: '-19s', opacity: 0.48, drift: '-14px' },
];

const CONFETTI_COLORS = ['#1e8291', '#de7467', '#e6c675', '#7ec4cf', '#f3b3a6'];

/** 検索バー右上にちょこんと添える季節別ワンポイント装飾 */
export function SeasonalSearchAccent({ event }: { readonly event: SeasonalEvent }) {
  if (event === 'none') {
    return null;
  }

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
        transform:
          event === 'christmas-eve' || event === 'christmas-day'
            ? 'rotate(16deg)'
            : 'rotate(10deg)',
        filter: 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.18))',
        zIndex: 2,
      }}
    >
      {(event === 'christmas-eve' || event === 'christmas-day') && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>サンタ帽の装飾</title>
          <path
            d="M7 22C9 10 18 4 28 8C31 9.2 33.5 11.5 35 14L27 16C25 13.5 22 12.8 19 14C21.5 16.2 24 19 25 22H7Z"
            fill="#a62c37"
          />
          <path
            d="M10.5 20.5C12.2 12.8 17.8 8 24.5 9.6C19.6 10.6 15.8 14.4 14.5 20.5H10.5Z"
            fill="#c24550"
            opacity="0.55"
          />
          <circle cx="35.2" cy="15.2" r="3.6" fill="#fffdf9" stroke="#e8dfd0" strokeWidth="1" />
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
      )}
      {event === 'new-year' && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>紅梅の装飾</title>
          <circle cx="20" cy="10" r="6" fill="#9e2a2b" />
          <circle cx="27" cy="16" r="6" fill="#b43c3d" />
          <circle cx="24" cy="24" r="6" fill="#9e2a2b" />
          <circle cx="16" cy="24" r="6" fill="#b43c3d" />
          <circle cx="13" cy="16" r="6" fill="#9e2a2b" />
          <circle cx="20" cy="17.5" r="3.2" fill="#f3d68d" />
        </svg>
      )}
      {event === 'sakura' && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>桜の花の装飾</title>
          <g fill="#f0a8bd" stroke="#d9829d" strokeWidth="0.6">
            <path d="M20 4C23 7 23 12 20 15C17 12 17 7 20 4Z" />
            <path d="M32 13C29 17 24 18 21 16C23 13 28 11 32 13Z" />
            <path d="M27 27C23 25 21 21 21 17C24 18 27 23 27 27Z" />
            <path d="M13 27C13 23 16 18 19 17C19 21 17 25 13 27Z" />
            <path d="M8 13C12 11 17 13 19 16C16 18 11 17 8 13Z" />
          </g>
          <circle cx="20" cy="16.5" r="3" fill="#f7e39c" />
        </svg>
      )}
      {event === 'yui-birthday' && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>バースデー王冠の装飾</title>
          <path
            d="M6 25L4 10L13 17L20 6L27 17L36 10L34 25H6Z"
            fill="#d9b45b"
            stroke="#b58d35"
            strokeWidth="1"
          />
          <rect x="6" y="24" width="28" height="4" rx="2" fill="#e6c675" />
          <circle cx="20" cy="19.5" r="2.6" fill="#1e8291" />
          <circle cx="12.5" cy="20.5" r="1.8" fill="#de7467" />
          <circle cx="27.5" cy="20.5" r="1.8" fill="#de7467" />
          <circle cx="20" cy="5.5" r="2" fill="#fffdf8" />
        </svg>
      )}
      {event === 'tanabata' && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>七夕の星の装飾</title>
          <path
            d="M20 3L23.5 11.5L32.8 12.2L25.8 18.2L27.9 27.2L20 22.3L12.1 27.2L14.2 18.2L7.2 12.2L16.5 11.5L20 3Z"
            fill="#dec47a"
            stroke="#b5943f"
            strokeWidth="0.9"
          />
          <circle cx="31" cy="7" r="1.8" fill="#7aa6d6" />
          <circle cx="9" cy="24" r="1.4" fill="#4f9678" />
        </svg>
      )}
      {event === 'halloween' && (
        <svg viewBox="0 0 40 32" width="100%" height="100%" fill="none" role="img">
          <title>魔女帽子の装飾</title>
          <ellipse cx="20" cy="24.5" rx="16" ry="4.5" fill="#4c3263" />
          <path d="M12 24L18 5C19 3 23 3 24 6L28 24H12Z" fill="#5d3e78" />
          <path d="M13 21.5H27L27.6 24H12.4L13 21.5Z" fill="#c96a28" />
          <rect x="18" y="21.2" width="4" height="3.2" rx="0.5" fill="#e0c06c" />
        </svg>
      )}
    </Box>
  );
}

/** ピーキングバーや Snackbar に添える季節別ミニアイコン */
export function SeasonalMiniIcon({
  event,
  size = 22,
}: {
  readonly event: SeasonalEvent;
  readonly size?: number;
}) {
  if (event === 'none') {
    return null;
  }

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
      {(event === 'christmas-eve' || event === 'christmas-day') && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>クリスマスツリー</title>
          <rect x="12" y="22.5" width="4" height="3.5" rx="0.8" fill="#7a5438" />
          <path d="M14 5L22.5 15.5H19L23.5 22.5H4.5L9 15.5H5.5L14 5Z" fill="#1f5c45" />
          <path d="M14 5L20 12.5H8L14 5Z" fill="#297357" />
          <path
            d="M14 1.6L15.1 4L17.6 4.3L15.7 6L16.2 8.4L14 7.1L11.8 8.4L12.3 6L10.4 4.3L12.9 4L14 1.6Z"
            fill="#d4af5f"
          />
          <circle cx="11.5" cy="14" r="1.2" fill="#f3d68d" />
          <circle cx="16.2" cy="16.8" r="1.3" fill="#a62c37" />
          <circle cx="10.2" cy="19.6" r="1.25" fill="#d9535f" />
          <circle cx="17.8" cy="20.1" r="1.15" fill="#f3d68d" />
        </svg>
      )}
      {event === 'new-year' && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>鏡餅</title>
          <rect x="5" y="21.5" width="18" height="3.5" rx="1" fill="#c29b45" />
          <path
            d="M7 21.5C7 17.5 10 15.5 14 15.5C18 15.5 21 17.5 21 21.5H7Z"
            fill="#fffdf8"
            stroke="#e2d7c2"
            strokeWidth="0.9"
          />
          <path
            d="M9.5 16C9.5 12.5 11.5 10.8 14 10.8C16.5 10.8 18.5 12.5 18.5 16H9.5Z"
            fill="#fffdf8"
            stroke="#e2d7c2"
            strokeWidth="0.9"
          />
          <circle cx="14" cy="8.2" r="2.8" fill="#e08030" />
          <path d="M14 5.4L16.2 4.2" stroke="#35684d" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      )}
      {event === 'sakura' && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>桜の花</title>
          <g fill="#e59db2" stroke="#c46883" strokeWidth="0.6">
            <circle cx="14" cy="8" r="4" />
            <circle cx="19.5" cy="12" r="4" />
            <circle cx="17.5" cy="18.5" r="4" />
            <circle cx="10.5" cy="18.5" r="4" />
            <circle cx="8.5" cy="12" r="4" />
          </g>
          <circle cx="14" cy="14" r="2.4" fill="#f7e39c" />
        </svg>
      )}
      {event === 'yui-birthday' && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>バースデーケーキ</title>
          <rect x="13" y="4.5" width="2" height="5.5" rx="0.7" fill="#1e8291" />
          <path d="M14 1.5C15.2 3 15.2 4.4 14 4.8C12.8 4.4 12.8 3 14 1.5Z" fill="#e6b647" />
          <rect
            x="5"
            y="10"
            width="18"
            height="14"
            rx="2.5"
            fill="#fffaf5"
            stroke="#e2d5c8"
            strokeWidth="0.9"
          />
          <path
            d="M5 13.5C7 16 9 13 11 15C13 17 15 13 17 15C19 17 21 14 23 13.5V10.5C23 10.2 22.8 10 22.5 10H5.5C5.2 10 5 10.2 5 10.5V13.5Z"
            fill="#de7467"
          />
          <circle cx="9.5" cy="10" r="1.4" fill="#1e8291" />
          <circle cx="18.5" cy="10" r="1.4" fill="#c9a44c" />
        </svg>
      )}
      {event === 'tanabata' && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>笹飾り</title>
          <path d="M14 25V4" stroke="#35755a" strokeWidth="2" strokeLinecap="round" />
          <path d="M14 10C10 8 7 8 5 9C8 11 11 12 14 10Z" fill="#35755a" />
          <path d="M14 13C18 11 21 11 23 12C20 14 17 15 14 13Z" fill="#468e6e" />
          <rect x="8.5" y="13" width="4.5" height="8" rx="0.8" fill="#dec47a" />
          <rect x="16" y="15.5" width="4.5" height="7" rx="0.8" fill="#6a95cc" />
          <circle cx="14" cy="4.2" r="2.2" fill="#dec47a" />
        </svg>
      )}
      {event === 'halloween' && (
        <svg viewBox="0 0 28 28" width="100%" height="100%" fill="none" role="img">
          <title>ジャック・オー・ランタン</title>
          <path
            d="M14 8V5.2C14 4.5 14.8 4.2 15.6 4.5"
            stroke="#4f6d43"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <ellipse cx="14" cy="16" rx="9.5" ry="7.8" fill="#c96a28" />
          <ellipse cx="14" cy="16" rx="4.5" ry="7.8" fill="#d97b38" />
          <path d="M9.5 13L11.5 15H8.5L9.5 13ZM18.5 13L19.5 15H16.5L18.5 13Z" fill="#3d274d" />
          <path
            d="M9.5 18.5C11.5 20.5 16.5 20.5 18.5 18.5L17 19.8L15.5 18.8L14 20.2L12.5 18.8L11 19.8L9.5 18.5Z"
            fill="#3d274d"
          />
        </svg>
      )}
    </Box>
  );
}

/** ボトムシート / ピーキングバー上部に引く季節カラーのガーランド風ライン */
export function SeasonalGarlandBorder({ event }: { readonly event: SeasonalEvent }) {
  const spec = getSeasonalVisualSpec(event);
  if (!spec) {
    return null;
  }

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
        background: spec.garlandGradient,
        opacity: 0.88,
        pointerEvents: 'none',
      }}
    />
  );
}

/** 画面全体へ重ねる季節ごとの控えめな演出オーバーレイ（パーティクル・飛行モチーフ・左下イラスト） */
export function SeasonalAmbientOverlay({ event }: { readonly event: SeasonalEvent }) {
  if (event === 'none') {
    return null;
  }

  const isBirthday = event === 'yui-birthday';
  const isSakura = event === 'sakura';
  const isNewYear = event === 'new-year';
  const isTanabata = event === 'tanabata';
  const isHalloween = event === 'halloween';
  const isChristmas = event === 'christmas-eve' || event === 'christmas-day';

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
      {/* 舞い降りるパーティクル（雪 / 桜の花びら / 金粉 / 紙吹雪 / 星） */}
      {FALLING_PARTICLES.map((particle, index) => {
        const bg = isSakura
          ? 'radial-gradient(circle, rgba(244,185,204,0.95) 0%, rgba(224,142,168,0.75) 100%)'
          : isNewYear
            ? 'radial-gradient(circle, rgba(235,202,118,0.95) 0%, rgba(201,158,64,0.45) 100%)'
            : isBirthday
              ? CONFETTI_COLORS[index % CONFETTI_COLORS.length]
              : isTanabata
                ? 'radial-gradient(circle, rgba(235,212,135,0.95) 0%, rgba(165,190,235,0.4) 100%)'
                : isHalloween
                  ? 'radial-gradient(circle, rgba(228,175,95,0.9) 0%, rgba(126,88,158,0.35) 100%)'
                  : 'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(255,253,249,0.55) 65%, rgba(255,255,255,0) 100%)';

        return (
          <Box
            key={`${event}-${particle.left}-${particle.delay}`}
            className="seasonal-particle"
            sx={{
              position: 'absolute',
              top: -18,
              left: particle.left,
              width: isBirthday
                ? particle.size * 0.9
                : isSakura
                  ? particle.size * 1.15
                  : particle.size,
              height: isBirthday
                ? particle.size * 0.55
                : isSakura
                  ? particle.size * 0.75
                  : particle.size,
              borderRadius: isBirthday ? '2px' : isSakura ? '65% 35% 65% 35%' : '50%',
              background: bg,
              boxShadow: isChristmas ? '0 0 6px rgba(255, 255, 255, 0.65)' : undefined,
              opacity: particle.opacity,
              animationDuration: particle.duration,
              animationDelay: particle.delay,
              ['--particle-drift' as string]: particle.drift,
            }}
          />
        );
      })}

      {/* 画面上方を静かに横切るワンポイントシルエット（クリスマス=ソリ / ハロウィン=コウモリ） */}
      {isChristmas && (
        <Box
          className="seasonal-glide"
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
            <path
              d="M4 31C14 29 24 31 32 30"
              stroke="#d4af5f"
              strokeWidth="1.3"
              strokeDasharray="2 3"
            />
            <path
              d="M30 33H55C59 33 61 30 60 27"
              stroke="#9e7a33"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <path
              d="M32 23H44L47 29H57C58 29 59 27 59 25H61C62 29 59 32 54 32H34C32 32 31 28 32 23Z"
              fill="#a62c37"
            />
            <circle cx="40.5" cy="18" r="3" fill="#fffdf9" stroke="#d8cfc0" strokeWidth="0.6" />
            <path d="M37.5 16.5C38.5 12 43 12 44 16.5H37.5Z" fill="#a62c37" />
            <circle cx="45" cy="13.8" r="1.2" fill="#fffdf9" />
            <path d="M36 23C36 19.5 44 19.5 44 23H36Z" fill="#a62c37" />
            <path d="M45 21C58 24 72 23 88 21" stroke="#b88b3a" strokeWidth="1" />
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
            <circle cx="124.2" cy="17.7" r="1.05" fill="#c73642" />
            <path d="M94 20.5C102 22 108 21 116 19" stroke="#b88b3a" strokeWidth="1" />
          </svg>
        </Box>
      )}
      {isHalloween && (
        <Box
          className="seasonal-glide"
          sx={{
            position: 'fixed',
            top: 'calc(env(safe-area-inset-top, 0px) + 122px)',
            left: 0,
            width: 82,
            height: 28,
            opacity: 0.65,
          }}
        >
          <svg viewBox="0 0 90 32" width="100%" height="100%" fill="none" role="img">
            <title>コウモリのシルエット装飾</title>
            <path
              d="M22 18C18 11 10 10 4 14C9 15 11 18 10 21C14 18 18 18 22 21C26 18 30 18 34 21C33 18 35 15 40 14C34 10 26 11 22 18Z"
              fill="#463159"
            />
            <path
              d="M62 11C59 6 54 5 49 8C53 9 54 11 53 13C56 11 59 11 62 13C65 11 68 11 71 13C70 11 71 9 75 8C70 5 65 6 62 11Z"
              fill="#5d3e78"
            />
          </svg>
        </Box>
      )}

      {/* 左下ピーキングバー直上の季節別モチーフイラスト */}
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
          filter: 'drop-shadow(0 2px 5px rgba(0, 0, 0, 0.16))',
        }}
      >
        {isChristmas && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>クリスマスツリーとプレゼント箱</title>
            <path d="M58 28L71 50H65L74 70H42L51 50H45L58 28Z" fill="#2d6e54" />
            <rect x="55.5" y="70" width="5" height="6" rx="1" fill="#7a5438" />
            <circle cx="58" cy="25" r="2.2" fill="#d4af5f" />
            <rect x="27" y="66" width="8" height="11" rx="1.2" fill="#6b4930" />
            <path d="M31 12L49 38H41L53 56H44L56 68H6L18 56H9L21 38H13L31 12Z" fill="#1f5c45" />
            <path d="M31 12L42 29H20L31 12Z" fill="#2a7558" />
            <path
              d="M31 3L33.2 8.2L38.8 8.7L34.6 12.2L35.9 17.6L31 14.7L26.1 17.6L27.4 12.2L23.2 8.7L28.8 8.2L31 3Z"
              fill="#d4af5f"
            />
            <path d="M21 33Q31 38 41 33" stroke="#e8c87b" strokeWidth="1.2" fill="none" />
            <path d="M16 50Q31 57 46 50" stroke="#e8c87b" strokeWidth="1.2" fill="none" />
            <circle cx="24" cy="36" r="2.1" fill="#a62c37" />
            <circle cx="37" cy="34" r="2" fill="#f3d68d" />
            <circle cx="22" cy="52" r="2.2" fill="#f3d68d" />
            <circle cx="34" cy="54" r="2.3" fill="#a62c37" />
            <circle cx="42" cy="61" r="2.1" fill="#f3d68d" />
            <circle cx="17" cy="62" r="2" fill="#c94b57" />
            <rect x="44" y="64" width="16" height="13" rx="1.6" fill="#a62c37" />
            <rect x="50.5" y="64" width="3" height="13" fill="#f3d68d" />
            <rect x="44" y="69" width="16" height="2.6" fill="#f3d68d" />
            <path
              d="M52 64C49 60 45.5 60 47 64M52 64C55 60 58.5 60 57 64"
              stroke="#f3d68d"
              strokeWidth="1.6"
              fill="none"
            />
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
        )}
        {isNewYear && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>初日の出と富士山</title>
            {/* 初日の出 */}
            <circle cx="44" cy="40" r="20" fill="#d9534f" opacity="0.88" />
            <circle
              cx="44"
              cy="40"
              r="24"
              stroke="#e0bd68"
              strokeWidth="1.2"
              strokeDasharray="3 4"
            />
            {/* 富士山 */}
            <path d="M8 74L36 34H52L80 74H8Z" fill="#2d3f54" />
            <path d="M36 34H52L60 46L52 44L47 49L42 44L36 47L29 45L36 34Z" fill="#fcfaf4" />
            {/* 手前の松のアクセント */}
            <path
              d="M12 74C16 66 24 64 30 70M58 70C64 64 72 66 76 74"
              stroke="#35684d"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            {/* 金雲 */}
            <path d="M10 56H28M62 52H78" stroke="#c29b45" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        )}
        {isSakura && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>桜の枝</title>
            <path
              d="M6 76C22 64 38 48 64 30M34 52C38 40 46 28 56 20"
              stroke="#7c5b4f"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <g fill="#f2afc3" stroke="#d17993" strokeWidth="0.8">
              <circle cx="28" cy="54" r="9" />
              <circle cx="54" cy="36" r="10" />
              <circle cx="58" cy="20" r="7.5" />
              <circle cx="70" cy="30" r="7" />
              <circle cx="42" cy="40" r="7" />
            </g>
            <circle cx="28" cy="54" r="3" fill="#f7e39c" />
            <circle cx="54" cy="36" r="3.2" fill="#f7e39c" />
            <circle cx="58" cy="20" r="2.4" fill="#f7e39c" />
          </svg>
        )}
        {isBirthday && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>バルーンとギフトボックス</title>
            <path
              d="M28 40C28 52 34 58 36 68M58 34C58 48 52 58 50 68"
              stroke="#8aa3a8"
              strokeWidth="1.2"
            />
            <ellipse cx="28" cy="26" rx="13" ry="15" fill="#1e8291" />
            <ellipse cx="24" cy="20" rx="3" ry="5" fill="#63b7c4" opacity="0.55" />
            <ellipse cx="58" cy="22" rx="12" ry="14" fill="#de7467" />
            <ellipse cx="54" cy="17" rx="2.6" ry="4.5" fill="#f5b4ac" opacity="0.55" />
            <rect
              x="28"
              y="58"
              width="32"
              height="22"
              rx="2.5"
              fill="#fffaf5"
              stroke="#dfd3c3"
              strokeWidth="1"
            />
            <rect x="41.5" y="58" width="5" height="22" fill="#c9a44c" />
            <rect x="28" y="66.5" width="32" height="4.5" fill="#c9a44c" />
            <path
              d="M44 58C38 51 33 52 36 58M44 58C50 51 55 52 52 58"
              stroke="#c9a44c"
              strokeWidth="2.2"
              fill="none"
            />
          </svg>
        )}
        {isTanabata && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>七夕の笹と短冊</title>
            <path
              d="M18 80C24 54 36 30 60 12"
              stroke="#35755a"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path d="M26 54C16 48 10 46 6 48C14 54 20 56 26 54Z" fill="#35755a" />
            <path d="M36 38C46 32 54 30 62 34C52 38 44 40 36 38Z" fill="#468e6e" />
            <path d="M46 24C36 18 28 18 22 22C30 26 38 28 46 24Z" fill="#35755a" />
            <rect x="18" y="54" width="11" height="22" rx="1.2" fill="#dec47a" />
            <rect x="46" y="38" width="11" height="20" rx="1.2" fill="#5e8ec7" />
            <rect x="31" y="28" width="9" height="16" rx="1.2" fill="#d97b93" />
            <path
              d="M62 8L64 13L69 14L65 17.5L66 22.5L62 19.8L58 22.5L59 17.5L55 14L60 13L62 8Z"
              fill="#dec47a"
            />
          </svg>
        )}
        {isHalloween && (
          <svg viewBox="0 0 88 88" width="100%" height="100%" fill="none" role="img">
            <title>かぼちゃと月</title>
            <circle cx="58" cy="24" r="14" fill="#f0d284" opacity="0.88" />
            <path
              d="M42 40V32C42 29 45 27 48 29"
              stroke="#4f6d43"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <ellipse cx="42" cy="60" rx="26" ry="19" fill="#c96a28" />
            <ellipse cx="42" cy="60" rx="12" ry="19" fill="#d97b38" />
            <path d="M30 52L35 58H26L30 52ZM54 52L58 58H49L54 52Z" fill="#3d274d" />
            <path
              d="M29 66C35 72 49 72 55 66L51 70L46 67L42 71L38 67L33 70L29 66Z"
              fill="#3d274d"
            />
          </svg>
        )}
      </Box>
    </Box>
  );
}

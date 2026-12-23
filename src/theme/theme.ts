import { createTheme } from '@mui/material/styles';

/**
 * スマホ最優先（Google マップアプリ風）の MUI v9 テーマ定義。
 * 独自カスタム CSS を極力書かず、MUI 標準コンポーネントとテーマ設定だけで一貫した UI を構築する。
 */
const commonThemeOptions = {
  shape: {
    borderRadius: 16,
  },
  typography: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", Meiryo, sans-serif',
    button: {
      textTransform: 'none' as const,
      fontWeight: 600,
    },
  },
  components: {
    MuiChip: {
      styleOverrides: {
        root: {
          fontWeight: 500,
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: 999,
        },
      },
    },
    MuiInputBase: {
      styleOverrides: {
        // iPhone Safari のフォーカス時オートズーム（16px 未満の入力欄で発生）をアプリ全体で防ぐ
        input: {
          fontSize: '16px',
        },
      },
    },
  },
};

export const appTheme = createTheme({
  ...commonThemeOptions,
  palette: {
    mode: 'light',
    primary: {
      main: '#1a73e8',
      dark: '#1557b0',
      light: '#e8f0fe',
    },
    secondary: {
      main: '#d93025',
    },
    success: {
      main: '#188038',
    },
    warning: {
      main: '#e37400',
    },
    background: {
      default: '#f8f9fa',
      paper: '#ffffff',
    },
  },
});

/**
 * 日本時間のクリスマスイブ（12/24）・クリスマス（12/25）限定テーマ。
 * 原色の赤緑を避け、北欧風のフォレストグリーン・クランベリー・シャンパンゴールド・
 * ウォームアイボリーで地図の視認性を損なわない上品な配色にまとめる。
 */
export const christmasTheme = createTheme({
  ...commonThemeOptions,
  palette: {
    mode: 'light',
    primary: {
      main: '#1f5c45',
      dark: '#143d2d',
      light: '#e6f0ec',
    },
    secondary: {
      main: '#a62c37',
      dark: '#7d1f28',
      light: '#f9e8ea',
    },
    success: {
      main: '#2a6f4e',
    },
    warning: {
      main: '#b88b3a',
      dark: '#8f6a25',
      light: '#f8f1e1',
    },
    background: {
      default: '#faf7f2',
      paper: '#fffdf9',
    },
  },
  components: {
    ...commonThemeOptions.components,
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
  },
});

import { createTheme } from '@mui/material/styles';

/**
 * スマホ最優先（Google マップアプリ風）の MUI v9 テーマ定義。
 * 独自カスタム CSS を極力書かず、MUI 標準コンポーネントとテーマ設定だけで一貫した UI を構築する。
 */
export const appTheme = createTheme({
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
  shape: {
    borderRadius: 16,
  },
  typography: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans JP", Meiryo, sans-serif',
    button: {
      textTransform: 'none',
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
});

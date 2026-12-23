import { createTheme, type Theme } from '@mui/material/styles';
import type { SeasonalEvent } from './seasonalTheme.js';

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

const seasonalComponents = {
  ...commonThemeOptions.components,
  MuiPaper: {
    styleOverrides: {
      root: {
        backgroundImage: 'none',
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

/** お正月仕様（JST 1/1〜1/3）: 紅・金箔・藍・和紙ホワイト */
export const newYearTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
  palette: {
    mode: 'light',
    primary: {
      main: '#9e2a2b',
      dark: '#751c1d',
      light: '#f9eaea',
    },
    secondary: {
      main: '#2d3f54',
    },
    success: {
      main: '#35684d',
    },
    warning: {
      main: '#c29b45',
    },
    background: {
      default: '#fcfaf4',
      paper: '#fffdf8',
    },
  },
});

/** 春・桜シーズン仕様（JST 3/25〜4/10）: 桜ローズ・若葉グリーン・薄桜背景 */
export const sakuraTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
  palette: {
    mode: 'light',
    primary: {
      main: '#c46883',
      dark: '#9b4a62',
      light: '#f9ebf0',
    },
    secondary: {
      main: '#568560',
    },
    success: {
      main: '#4e875c',
    },
    warning: {
      main: '#c9a66b',
    },
    background: {
      default: '#fdf8f9',
      paper: '#fffcfd',
    },
  },
});

/** 新垣結衣さん誕生日仕様（JST 6/11）: 沖縄アクア・コーラル・シャンパンゴールド */
export const yuiBirthdayTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
  palette: {
    mode: 'light',
    primary: {
      main: '#1e8291',
      dark: '#145e69',
      light: '#e4f4f6',
    },
    secondary: {
      main: '#de7467',
    },
    success: {
      main: '#2a856f',
    },
    warning: {
      main: '#c9a44c',
    },
    background: {
      default: '#f6fbfc',
      paper: '#fcfeff',
    },
  },
});

/** 七夕仕様（JST 7/7）: 藍・笹の葉グリーン・天の川ゴールド */
export const tanabataTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
  palette: {
    mode: 'light',
    primary: {
      main: '#2a4875',
      dark: '#1c3252',
      light: '#e6edf7',
    },
    secondary: {
      main: '#35755a',
    },
    success: {
      main: '#35755a',
    },
    warning: {
      main: '#c4a351',
    },
    background: {
      default: '#f6f8fc',
      paper: '#fcfdff',
    },
  },
});

/** ハロウィン仕様（JST 10/29〜10/31）: ロイヤルパープル・パンプキンアンバー */
export const halloweenTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
  palette: {
    mode: 'light',
    primary: {
      main: '#5d3e78',
      dark: '#412a54',
      light: '#efeaf4',
    },
    secondary: {
      main: '#c96a28',
    },
    success: {
      main: '#4c7356',
    },
    warning: {
      main: '#c96a28',
    },
    background: {
      default: '#faf7f5',
      paper: '#fffcf9',
    },
  },
});

/** クリスマス仕様（JST 12/24〜12/25）: フォレストグリーン・クランベリー・シャンパンゴールド */
export const christmasTheme = createTheme({
  ...commonThemeOptions,
  components: seasonalComponents,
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
});

/** 季節イベント ID に対応する MUI テーマを返す */
export function resolveMuiThemeForEvent(event: SeasonalEvent): Theme {
  switch (event) {
    case 'new-year':
      return newYearTheme;
    case 'sakura':
      return sakuraTheme;
    case 'yui-birthday':
      return yuiBirthdayTheme;
    case 'tanabata':
      return tanabataTheme;
    case 'halloween':
      return halloweenTheme;
    case 'christmas-eve':
    case 'christmas-day':
      return christmasTheme;
    default:
      return appTheme;
  }
}

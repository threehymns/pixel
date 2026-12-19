import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
        allowedHosts: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      optimizeDeps: {
        // Pre-bundle deps up front so opening lazy panels/dialogs in dev never
        // triggers mid-session dependency re-optimization reloads (and duplicate bursts).
        include: [
          'react',
          'react-dom',
          'react-dom/client',
          'react/compiler-runtime',
          'clsx',
          'tailwind-merge',
          'lucide-react',
          'motion/react',
          'omggif',
          'pako',
          '@ui-sdk/core',
          '@ui-sdk/core/color',
          '@ui-sdk/react/alert-dialog',
          '@ui-sdk/react/button',
          '@ui-sdk/react/checkbox',
          '@ui-sdk/react/collapsible',
          '@ui-sdk/react/color-picker',
          '@ui-sdk/react/command',
          '@ui-sdk/react/dialog',
          '@ui-sdk/react/drawer',
          '@ui-sdk/react/field',
          '@ui-sdk/react/file-input',
          '@ui-sdk/react/input',
          '@ui-sdk/react/listbox',
          '@ui-sdk/react/menu',
          '@ui-sdk/react/menubar',
          '@ui-sdk/react/meter',
          '@ui-sdk/react/number-input',
          '@ui-sdk/react/popover',
          '@ui-sdk/react/primitive',
          '@ui-sdk/react/progress',
          '@ui-sdk/react/radio',
          '@ui-sdk/react/resizable',
          '@ui-sdk/react/scroll-area',
          '@ui-sdk/react/segmented-control',
          '@ui-sdk/react/select',
          '@ui-sdk/react/separator',
          '@ui-sdk/react/shortcuts',
          '@ui-sdk/react/slider',
          '@ui-sdk/react/switch',
          '@ui-sdk/react/tabs',
          '@ui-sdk/react/textarea',
          '@ui-sdk/react/toast',
          '@ui-sdk/react/toggle',
          '@ui-sdk/react/toolbar',
          '@ui-sdk/react/tooltip',
          '@ui-sdk/react/tree',
        ],
      },
      plugins: [
        react({
          babel: {
            plugins: [['babel-plugin-react-compiler', { target: '19' }]],
          },
        }),
        tailwindcss(),
      ],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});

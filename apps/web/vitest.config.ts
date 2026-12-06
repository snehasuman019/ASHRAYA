import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    envDir: false,
    test: {
      environment: 'jsdom',
      include: ['tests/**/*.component.test.tsx'],
      restoreMocks: true,
    },
  }),
)

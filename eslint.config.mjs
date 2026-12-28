import vue from 'eslint-plugin-vue'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'

const restrict = (...groups) => ({
  'no-restricted-imports': ['error', { patterns: groups.map(([group, message]) => ({ group, message })) }],
})
const ui = [['reka-ui', 'reka-ui/*', '**/ui/components/*', '**/components/*.vue'], 'Import controls from @/ui/components.']
const native = [['@tauri-apps/*'], 'Use the platform adapters.']
const layers = (...names) => [names.map(name => '**/' + name + '/**'), 'Keep the dependency direction described in docs/project/architecture.md.']

export default defineConfigWithVueTs(
  vue.configs['flat/essential'],
  vueTsConfigs.base,
  {
    files: ['src/**/*.{ts,vue}', 'tests/**/*.{ts,vue}'],
    languageOptions: { parserOptions: { projectService: true, extraFileExtensions: ['.vue'] } },
    rules: {
      'vue/multi-word-component-names': 'off',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: false }],
      '@typescript-eslint/no-explicit-any': 'error',
      ...restrict(ui, native),
    },
  },
  { files: ['src/domain/**'], rules: restrict(ui, native, layers('app', 'storage', 'rocket', 'platform', 'ui', 'demo'), [['vue'], 'Domain rules must work without Vue.']) },
  { files: ['src/rocket/**'], rules: restrict(ui, native, layers('app', 'ui', 'demo', 'storage')) },
  { files: ['src/storage/**'], rules: restrict(ui, native, layers('app', 'ui', 'demo', 'rocket')) },
  { files: ['src/platform/**'], rules: restrict(ui, layers('app', 'ui', 'demo', 'rocket', 'storage')) },
  { files: ['src/app/**'], rules: restrict(ui, native, layers('ui')) },
  { files: ['src/ui/**', 'src/App.vue'], rules: restrict(ui, native, layers('storage', 'rocket')) },
  { files: ['src/ui/components/**'], rules: restrict(native, layers('domain', 'app', 'storage', 'rocket', 'demo', 'features', 'shared')) },
)

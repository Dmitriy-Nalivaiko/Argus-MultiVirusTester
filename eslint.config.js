import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'

const noRawHtml = 'Вставка HTML запрещена: имена файлов и детектов приходят от злоумышленника. Используйте текст.'

export default defineConfig(
  { ignores: ['web/dist/', 'node_modules/', 'coverage/'] },
  js.configs.recommended,
  tseslint.configs.strict,
  { files: ['web/**/*.{ts,tsx}'], extends: [reactHooks.configs.flat.recommended] },
  {
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-syntax': [
        'error',
        { selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']", message: noRawHtml },
        { selector: 'AssignmentExpression[left.property.name=/^(innerHTML|outerHTML)$/]', message: noRawHtml },
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: noRawHtml },
        { selector: 'AssignmentExpression[left.property.value=/^(innerHTML|outerHTML)$/]', message: noRawHtml },
        { selector: "CallExpression[callee.object.name='document'][callee.property.name=/^(write|writeln)$/]", message: noRawHtml },
        { selector: "CallExpression[callee.property.name='createContextualFragment']", message: noRawHtml },
        { selector: "JSXAttribute[name.name='srcDoc']", message: noRawHtml },
        { selector: "NewExpression[callee.name='DOMParser']", message: noRawHtml },
      ],
    },
  },
)

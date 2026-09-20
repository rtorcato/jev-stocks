import { fileURLToPath } from 'node:url'
import base from '@rtorcato/repo-tooling/vitest/config'
import { defineConfig, mergeConfig } from 'vitest/config'

// The shared preset supplies the node environment, globals and coverage
// reporters. Only the things it deliberately leaves to consumers are set here:
// the path alias (which cannot be resolved from inside node_modules) and where
// this project keeps its tests.
export default mergeConfig(
	base,
	defineConfig({
		resolve: {
			alias: { '#': fileURLToPath(new URL('./src', import.meta.url)) },
		},
		test: {
			include: ['tests/**/*.test.ts'],
		},
	})
)

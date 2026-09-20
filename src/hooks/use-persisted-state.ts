import {
	getLocalStorage,
	isLocalStorageAvailable,
	setLocalStorage,
} from '@rtorcato/browser-common/localstorage'
import * as React from 'react'

/**
 * State that survives a reload, for per-viewer conveniences only - the chart
 * range you last looked at, the horizon you last picked.
 *
 * The stored value is read after mount, never during render: the server has no
 * localStorage, and a value read during render would not match the markup the
 * server sent. Storage can also be unavailable (private windows, blocked site
 * data), which the browser-common wrapper reports instead of throwing.
 */
export function usePersistedState<T>(
	key: string,
	fallback: T,
	isValid: (value: unknown) => value is T
): [T, (value: T) => void] {
	const [value, setValue] = React.useState<T>(fallback)

	// Held in a ref so a caller passing an inline predicate cannot cause the
	// stored value to be re-read and clobber the choice they just made.
	const isValidRef = React.useRef(isValid)
	isValidRef.current = isValid

	React.useEffect(() => {
		if (!isLocalStorageAvailable()) return
		const stored = getLocalStorage(key)
		if (isValidRef.current(stored)) setValue(stored)
	}, [key])

	const update = React.useCallback(
		(next: T) => {
			setValue(next)
			if (isLocalStorageAvailable()) setLocalStorage(key, next)
		},
		[key]
	)

	return [value, update]
}

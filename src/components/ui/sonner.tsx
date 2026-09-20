import { useTheme } from '@rtorcato/react-common'
import { Toaster as Sonner, type ToasterProps } from 'sonner'

function Toaster(props: ToasterProps) {
	const { resolvedTheme } = useTheme()
	return (
		<Sonner
			className="toaster group"
			position="bottom-center"
			theme={(resolvedTheme as ToasterProps['theme']) ?? 'system'}
			toastOptions={{
				classNames: {
					toast:
						'group toast group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border group-[.toaster]:shadow-lg',
					description: 'group-[.toast]:text-muted-foreground',
				},
			}}
			{...props}
		/>
	)
}

export { Toaster }

import { SidebarTrigger } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

interface PageHeaderProps {
  title: string
  className?: string
  /** Width classes of the page content, so the title keeps the content's left edge on wide screens. */
  containerClassName?: string
}

/**
 * Top bar with the sidebar toggle and the page's `<h1>`.
 * Dashboard and Skill Tree render it, so the title keeps one size and position between pages.
 * @param title - Page name shown as the heading.
 * @param className - Page-specific bar colors.
 * @param containerClassName - Centering and max-width classes shared with the page content.
 * @example
 * <PageHeader title="Dashboard" containerClassName="mx-auto w-full max-w-[1212px]" />
 */
export function PageHeader({
  title,
  className,
  containerClassName,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        'window-drag-region relative flex h-16 shrink-0 items-center border-b',
        className,
      )}
    >
      {/* 10px puts the 16px glyph inside the 28px button on the page's 16px gutter. */}
      <SidebarTrigger className="no-drag pointer-coarse:after:absolute pointer-coarse:after:-inset-2 absolute left-2.5" />
      <div className={cn('w-full px-4', containerClassName)}>
        {/* 25px = card border + card padding: the title starts where card text starts. */}
        <h1 className="type-h2 pl-[25px] font-semibold">{title}</h1>
      </div>
    </header>
  )
}

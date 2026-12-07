interface PageHeaderProps {
  title: string
  description?: string
}

/** 一级内容页共用的标题区。 */
export function PageHeader({ title, description }: PageHeaderProps) {
  return (
    <header className="flex flex-col gap-2 border-b border-hair pb-6">
      <h1 className="font-serif text-3xl font-medium tracking-tight text-foreground sm:text-4xl">{title}</h1>
      {description && <p className="max-w-[46rem] text-sm leading-relaxed text-muted-foreground">{description}</p>}
    </header>
  )
}

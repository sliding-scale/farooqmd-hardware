export function SectionPage({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <section className="max-w-3xl">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
        {title}
      </h1>
      <p className="mt-2 text-sm leading-6 text-slate-500">{description}</p>
    </section>
  );
}

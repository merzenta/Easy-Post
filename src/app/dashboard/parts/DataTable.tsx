import type { ReactNode } from 'react';
import { Icon } from './PageHeader';
import { Shimmer, TableSkeletonRows } from './Skeletons';
type Column<T> = {
  compact?: string;
  title: string;
  render: (row: T) => ReactNode;
  kind?: 'id' | 'amount' | 'status' | 'action' | 'wide';
};
export function Status({ children, tone = 'neutral' }: { children: ReactNode; tone?: string }) {
  return <span className={'ep-pill ' + tone}>{children}</span>;
}
export function DataTable<T extends { id: string }>({
  rows,
  columns,
  noun,
  title,
  description,
  icon,
  tools,
  empty,
  loading = false,
}: {
  rows: T[];
  columns: Column<T>[];
  noun: string;
  title: string;
  description: string;
  icon: string;
  tools?: ReactNode;
  empty?: ReactNode;
  loading?: boolean;
}) {
  return (
    <section className='ep-card' aria-busy={loading}>
      <header>
        <div>
          <h2>
            <Icon name={icon} />
            {title}
          </h2>
          {description}
        </div>
        {tools}
      </header>
      {(!loading && empty) || (
        <>
          <table aria-label={title}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th scope='col' key={c.title} className={c.kind}>
                    {c.compact ? (
                      <>
                        <span className='ep-long'>{c.title}</span>
                        <span className='ep-short'>{c.compact}</span>
                      </>
                    ) : (
                      c.title
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            {loading ? (
              <TableSkeletonRows columns={columns} />
            ) : (
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    {columns.map((c) => (
                      <td key={c.title} className={c.kind} data-label={c.title}>
                        <div>{c.render(row)}</div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
          <footer>
            {loading ? <Shimmer width={70} /> : `${rows.length} ${noun}${rows.length === 1 ? '' : 's'}`}
          </footer>
        </>
      )}
    </section>
  );
}

export function Panel({
  title,
  subtitle,
  icon,
  suffix,
  children,
}: {
  title: string;
  subtitle: string;
  icon: string;
  suffix?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className='ep-card'>
      <header>
        <div>
          <h2>
            <Icon name={icon} />
            {title}
          </h2>
          {subtitle}
        </div>
        {suffix}
      </header>
      <div className='ep-body'>{children}</div>
    </section>
  );
}

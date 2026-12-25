export function Shimmer({ width = '100%', height = 14 }: { width?: string | number; height?: number }) {
  return <span aria-hidden='true' className='ep-skeleton' style={{ width, height }} />;
}

export function MetricsSkeleton() {
  return (
    <section className='ep-metrics' aria-hidden='true'>
      {[56, 42, 116].map((width) => (
        <article key={width}>
          <div>
            <Shimmer width='48%' />
            <Shimmer width={20} height={20} />
          </div>
          <strong>
            <Shimmer width={width} height={30} />
          </strong>
          <small>
            <Shimmer width='65%' height={12} />
          </small>
        </article>
      ))}
    </section>
  );
}

type LoadingColumn = { title: string; kind?: string };

export function TableSkeletonRows({ columns }: { columns: LoadingColumn[] }) {
  return (
    <tbody aria-hidden='true' className='ep-skeleton-rows'>
      {[0, 1, 2, 3, 4].map((row) => (
        <tr key={row}>
          {columns.map(({ title, kind }, index) => (
            <td key={title} className={kind} data-label={title}>
              <div>
                {kind === 'action' ? (
                  <Shimmer width={104} height={36} />
                ) : kind === 'status' ? (
                  <Shimmer width={84} height={26} />
                ) : (
                  <Shimmer width={kind === 'amount' ? 54 : 54 + ((row + index) % 3) * 13} />
                )}
              </div>
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

const orderColumns = [
  { title: 'Order', kind: 'id' },
  { title: 'Date' },
  { title: 'Customer' },
  { title: 'Destination' },
  { title: 'Shipping option', kind: 'wide' },
  { title: 'Total', kind: 'amount' },
  { title: 'Status', kind: 'status' },
  { title: 'Actions', kind: 'action' },
];

export function DashboardSkeleton() {
  return (
    <main className='ep-app' role='status' aria-label='Loading EasyPost dashboard'>
      <header className='ep-head ep-skeleton-stack' aria-hidden='true'>
        <Shimmer width={200} />
        <Shimmer width={490} height={34} />
        <Shimmer width={610} />
      </header>
      <div className='ep-nav ep-skeleton-nav' aria-hidden='true'>
        {[160, 148, 115, 120, 132, 164].map((width) => (
          <Shimmer key={width} width={width} height={18} />
        ))}
      </div>
      <div className='ep-content' aria-hidden='true'>
        <MetricsSkeleton />
        <section className='ep-card'>
          <header>
            <PanelHeading />
          </header>
          <table>
            <thead>
              <tr>
                {orderColumns.map(({ title, kind }) => (
                  <th key={title} className={kind}>
                    <Shimmer width='65%' height={12} />
                  </th>
                ))}
              </tr>
            </thead>
            <TableSkeletonRows columns={orderColumns} />
          </table>
          <footer>
            <Shimmer width={70} />
          </footer>
        </section>
      </div>
    </main>
  );
}

function PanelHeading() {
  return (
    <div className='ep-skeleton-stack'>
      <Shimmer width={190} height={20} />
      <Shimmer width={420} />
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className='ep-stack ep-settings' role='status' aria-label='Loading shipping settings'>
      {[
        { name: 'credentials', rows: [3] },
        { name: 'carriers', rows: [4] },
        { name: 'warehouse', rows: [2, 2, 3, 2] },
        { name: 'pricing', rows: [3, 2] },
      ].map(({ name, rows }) => (
        <section className='ep-card' key={name} aria-hidden='true'>
          <header>
            <PanelHeading />
            {name === 'credentials' && <Shimmer width={42} height={32} />}
          </header>
          <div className='ep-body ep-skeleton-stack'>
            {rows.map((count, row) => (
              <div className='ep-skeleton-fields' key={row}>
                {Array.from({ length: count }, (_, field) => (
                  <div className='ep-skeleton-stack' key={field}>
                    {name === 'carriers' ? (
                      <Shimmer width={96} height={20} />
                    ) : (
                      <>
                        <Shimmer width='42%' />
                        <Shimmer height={36} />
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function UsageSkeleton() {
  return (
    <div className='ep-skeleton-stack' role='status' aria-label='Loading subscription and usage'>
      <div className='ep-skeleton-pair'>
        <Shimmer width='23%' height={24} />
        <Shimmer width='30%' />
      </div>
      <div className='ep-skeleton-pair'>
        <Shimmer width='34%' />
        <Shimmer width='21%' />
      </div>
      <Shimmer height={8} />
    </div>
  );
}

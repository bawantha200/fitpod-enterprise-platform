function AdminScrollRegion({ label, children, className = '' }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={'min-w-0 max-w-full overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-adm-lime ' + className}>
      {children}
    </div>
  );
}

export default AdminScrollRegion;

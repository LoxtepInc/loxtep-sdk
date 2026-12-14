import type { QueryFacade, SqlOptions } from './query.js';
function quote(value: string) {
  if (!value || value.includes('\0')) throw new TypeError('Expected a column or table name');
  return '"' + value.replaceAll('"', '""') + '"';
}

export class TableQuery {
  private columns = '*';
  private filters: string[] = [];
  private ordering: string[] = [];
  private values: (string | number | boolean)[] = [];
  constructor(
    private query: QueryFacade,
    private name: string,
    private options: Omit<SqlOptions, 'parameters'>,
  ) {}
  select(...fields: string[]) {
    this.columns = fields.map(quote).join(', ') || '*';
    return this;
  }
  where(field: string, value: string | number | boolean | null) {
    this.filters.push(quote(field) + (value === null ? ' IS NULL' : ' = ?'));
    if (value !== null) this.values.push(value);
    return this;
  }
  orderBy(field: string, direction: 'asc' | 'desc' = 'asc') {
    if (direction !== 'asc' && direction !== 'desc') throw new TypeError('Invalid sort direction');
    this.ordering.push(quote(field) + ' ' + direction.toUpperCase());
    return this;
  }
  limit(limit: number) {
    this.options = { ...this.options, limit };
    return this;
  }
  offset(offset: number) {
    this.options = { ...this.options, offset };
    return this;
  }
  execute() {
    const sql =
      'SELECT ' +
      this.columns +
      ' FROM ' +
      quote(this.name) +
      (this.filters.length ? ' WHERE ' + this.filters.join(' AND ') : '') +
      (this.ordering.length ? ' ORDER BY ' + this.ordering.join(', ') : '');
    return this.query.sql(sql, { ...this.options, parameters: [...this.values] });
  }
}

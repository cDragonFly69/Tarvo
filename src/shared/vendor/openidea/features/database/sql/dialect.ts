// OpenIDEA (Apache-2.0), modified for Tavro. See src/renderer/src/vendor/openidea/NOTICE.
/** Per-dialect SQL vocabulary: reserved words, statement starters and built-in functions. */
export type SqlDriver =
  | 'sqlite'
  | 'postgres'
  | 'mysql'
  | 'sqlServer'
  | 'clickhouse'
  | 'oracle'
  | 'snowflake'
  | 'jdbc'
  | 'duckdb'
export function sqlWordUpper(word: string, driver?: SqlDriver): string {
  return driver === 'duckdb'
    ? word.replace(/[a-z]/g, (letter) => letter.toUpperCase())
    : word.toUpperCase()
}

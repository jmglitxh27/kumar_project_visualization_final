-- aggregate.sql - DuckDB SQL run by prepare_data.py (proposal Section 4.4): per-seed runs -> one row per map cell.
-- {runs}, {expected} and {out} are file paths filled in by the script.
COPY (
  WITH runs AS (
    SELECT * FROM read_csv('{runs}', header = true, columns = {
      'mode': 'VARCHAR', 'seed': 'INTEGER', 'cutoff_hz': 'DOUBLE', 'order': 'INTEGER', 'gap_hz': 'DOUBLE',
      'snr_in_db': 'DOUBLE', 'rmse_before': 'DOUBLE', 'rmse_after': 'DOUBLE', 'snr_out_db': 'DOUBLE',
      'record': 'VARCHAR', 'noise_record': 'VARCHAR'})
    WHERE mode = 'simulation'
  ),
  agg AS (
    SELECT cutoff_hz, gap_hz,
           quantile_cont(rmse_after, 0.50) AS rmse_mc_median,
           quantile_cont(rmse_after, 0.25) AS rmse_mc_q1,
           quantile_cont(rmse_after, 0.75) AS rmse_mc_q3,
           count(*)                         AS n_seeds
    FROM runs
    GROUP BY cutoff_hz, gap_hz
  )
  SELECT CAST(a.cutoff_hz AS INTEGER) AS cutoff_hz, CAST(a.gap_hz AS INTEGER) AS gap_hz, e.rmse_expected,
         a.rmse_mc_median, a.rmse_mc_q1, a.rmse_mc_q3, a.n_seeds
  FROM agg a
  JOIN read_csv('{expected}', header = true, columns = {'cutoff_hz': 'DOUBLE', 'gap_hz': 'DOUBLE', 'rmse_expected': 'DOUBLE'}) e
    ON a.cutoff_hz = e.cutoff_hz AND a.gap_hz = e.gap_hz
  ORDER BY a.cutoff_hz, a.gap_hz
) TO '{out}' (HEADER, DELIMITER ',');

import { loadProcessed } from '@/lib/loader';

/** The small tables the planner, PO email and alert job read. (Skips the 547K-row daily_sales so tests stay fast.) */
export const PLANNER_TABLES = ['meta', 'stores', 'skus', 'suppliers', 'inventory_position', 'policy', 'recommendations', 'backtest_metrics'];
export const loadPlannerData = () => loadProcessed({ only: PLANNER_TABLES });

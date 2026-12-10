import { useQuery } from '@tanstack/react-query'
import { apiRequest } from './client'
import { downloadFile } from './sod'
import { SUPPORTED_REPORT_CATALOG_VERSION, validateReportAvailability } from '@/lib/uiVersion'
import type { ReportsView } from '@/hooks/useViewHistory'

export { SUPPORTED_REPORT_CATALOG_VERSION, validateReportAvailability }

/** A column of a configurable tabular report, as the backend report catalog defines it. */
export interface ReportColumn { key: string; label: string; required: boolean; default: boolean }

/** One selectable dataset within a consolidated report definition (RPT-01). */
export interface ReportDataset {
  id: string
  label: string
  description: string
  formats: string[]
  contexts: string[]
  source_workspace: string
  columns: ReportColumn[] | null
}

/** One report of the backend catalog (`GET /api/reports/availability`), with its availability for the signed-in account. */
export interface ReportDefinition {
  id: string
  page: ReportsView
  title: string
  description: string
  formats: string[]
  contexts: string[]
  icon?: string
  source_workspace?: string
  available: boolean
  reason: string | null
  datasets: ReportDataset[]
  columns: ReportColumn[] | null
}

export interface ReportAvailabilityFeatures {
  sod: boolean
  user_role_mapping: boolean
}

export interface ReportAvailabilityData {
  users_loaded: boolean
  directory_loaded: boolean
}

export interface ReportAvailability {
  catalog_version?: number
  pages: ReportsView[]
  reports: ReportDefinition[]
  sod_enabled: boolean
  can_export?: boolean
  features?: ReportAvailabilityFeatures
  data?: ReportAvailabilityData
}

export interface ReportTemplateConfig {
  format: string
  context_mode: 'dynamic' | 'fixed'
  context: string
  filters: Record<string, unknown>
  parameters: Record<string, unknown>
  columns: string[]
  delimiter: string
  document_options: Record<string, unknown>
  xlsx_options: Record<string, unknown>
}

export interface ReportTemplate {
  id: string
  scope: 'personal' | 'shared'
  report_id: string
  report_title: string
  report_page: ReportsView
  dataset: string
  name: string
  description: string
  schema_version: number
  config: ReportTemplateConfig
  created_utc: string
  modified_utc: string
  created_by: string
  modified_by: string
  can_edit: boolean
  compatible: boolean
  warnings: string[]
}

export interface ReportRunPayload {
  dataset: string
  format: string
  context_mode: 'dynamic' | 'fixed'
  context: string
  filters: Record<string, unknown>
  parameters: Record<string, unknown>
  columns: string[]
  delimiter: string
  document_options: Record<string, unknown>
  xlsx_options: Record<string, unknown>
}

export interface FindingsComparison {
  since?: string | null
  previous_findings: number
  current_findings: number
  newly_detected: number
  no_longer_detected: number
  net_reduction: number
  reduction_pct: number | null
}

export interface ReportPreviewResponse {
  total_rows: number
  scope_note?: string
  columns?: { key: string; label: string }[]
  rows?: string[][]
  summary?: Record<string, number>
  totals?: { users: number; risks: number; activities: number; findings?: number; total_risk_findings?: number; total_activity_findings?: number }
  findings_comparison?: FindingsComparison | null
  sections?: { key: string; title: string; rows: number }[]
  status?: string
  status_statement?: string
  snapshot_checksum?: string
  model_checksum?: string
  limitation?: string
  ambiguous_excluded?: number
}

export const REPORT_EXPORT_FILE = /^authlens-[A-Za-z0-9._-]+\.(csv|xlsx|pdf|docx)$/

export const fetchReportAvailability = () => apiRequest<ReportAvailability>('/api/reports/availability')

export interface ReportAvailabilityState {
  pages: ReportsView[]
  reports: ReportDefinition[]
  sodEnabled: boolean
  canExport: boolean
  features: ReportAvailabilityFeatures | null
  data: ReportAvailabilityData | null
  loading: boolean
  fetching: boolean
  isError: boolean
  error: Error | null
  incompatible: boolean
  incompatibleReason: string | null
  refetch: () => Promise<unknown>
}

export function useReportAvailability(): ReportAvailabilityState {
  const query = useQuery({ queryKey: ['report-availability'], queryFn: fetchReportAvailability, staleTime: 30_000 })
  const validation = query.data !== undefined ? validateReportAvailability(query.data) : { valid: true, reason: null }
  const usable = query.data !== undefined && validation.valid ? query.data : undefined
  return {
    pages: usable?.pages ?? [],
    reports: usable?.reports ?? [],
    sodEnabled: usable?.sod_enabled ?? false,
    canExport: usable?.can_export ?? true,
    features: usable?.features ?? null,
    data: usable?.data ?? null,
    loading: query.isLoading,
    fetching: query.isFetching,
    isError: query.isError,
    error: query.error instanceof Error ? query.error : query.isError ? new Error('Report availability could not be loaded.') : null,
    incompatible: query.data !== undefined && !validation.valid,
    incompatibleReason: validation.reason,
    refetch: () => query.refetch(),
  }
}

export const fetchReportTemplates = (reportId?: string) =>
  apiRequest<{ items: ReportTemplate[] }>(reportId ? `/api/reports/templates?report_id=${encodeURIComponent(reportId)}` : '/api/reports/templates')

export const createReportTemplate = (payload: {
  scope: 'personal' | 'shared'
  report_id: string
  dataset: string
  name: string
  description: string
  config: ReportTemplateConfig
}) => apiRequest<ReportTemplate>('/api/reports/templates', 'POST', payload)

export const updateReportTemplate = (id: string, payload: {
  name?: string
  description?: string
  dataset?: string
  config?: ReportTemplateConfig
  expected_modified?: string
}) => apiRequest<ReportTemplate>(`/api/reports/templates/${encodeURIComponent(id)}`, 'PUT', payload)

export const duplicateReportTemplate = (id: string, payload: { scope?: 'personal' | 'shared'; name?: string } = {}) =>
  apiRequest<ReportTemplate>(`/api/reports/templates/${encodeURIComponent(id)}/duplicate`, 'POST', payload)

export const deleteReportTemplate = (id: string) =>
  apiRequest<{ status: string }>(`/api/reports/templates/${encodeURIComponent(id)}`, 'DELETE')

export const previewReport = (reportId: string, payload: ReportRunPayload) =>
  apiRequest<ReportPreviewResponse>(`/api/reports/preview/${encodeURIComponent(reportId)}`, 'POST', payload)

export const downloadReport = (reportId: string, payload: ReportRunPayload) =>
  downloadFile(`/api/reports/run/${encodeURIComponent(reportId)}`, { method: 'POST', body: payload, namePattern: REPORT_EXPORT_FILE })

import { requireSupabase, throwOnError } from './client'
import { currentCompanyId } from './masterData'
import type { BranchTransferShipment, InTransitStockRow } from '../types/orders'

type RpcResult<T = unknown> = { data: T; error: { message: string } | null }
const callRpc = <T = unknown>(name: string, args?: Record<string, unknown>) =>
  (requireSupabase().rpc as unknown as (functionName: string, parameters?: Record<string, unknown>) => Promise<RpcResult<T>>)(name, args)

const getTable = (tableName: string) => requireSupabase().from(tableName as 'customers')

export async function fetchBranchTransferShipments(
  branchId?: string,
  statusFilter?: string
): Promise<BranchTransferShipment[]> {
  const companyId = await currentCompanyId()
  let query = getTable('branch_transfer_shipments')
    .select(`
      *,
      source_branch:source_branch_id (id, name, code),
      destination_branch:destination_branch_id (id, name, code),
      items:branch_transfer_shipment_items (
        id, product_variant_id, dispatched_quantity, received_quantity, unit_cost,
        discrepancy_quantity, discrepancy_reason,
        discrepancy_resolution, discrepancy_resolved_at, discrepancy_resolved_by,
        variant:product_variant_id (
          id, variant_name, sku, barcode,
          product:product_id (id, name, product_code)
        )
      )
    `)
    .eq('company_id', companyId)
    .order('created_at', { ascending: false })

  if (branchId && branchId !== 'all') {
    query = query.or(`source_branch_id.eq.${branchId},destination_branch_id.eq.${branchId}`)
  }

  if (statusFilter && statusFilter !== 'all') {
    query = query.eq('status', statusFilter)
  }

  const { data, error } = await query
  throwOnError(error)
  return (data || []) as unknown as BranchTransferShipment[]
}

export async function fetchShipmentDetails(shipmentId: string): Promise<BranchTransferShipment | null> {
  const companyId = await currentCompanyId()
  const { data, error } = await getTable('branch_transfer_shipments')
    .select(`
      *,
      source_branch:source_branch_id (id, name, code),
      destination_branch:destination_branch_id (id, name, code),
      items:branch_transfer_shipment_items (
        id, product_variant_id, dispatched_quantity, received_quantity, unit_cost,
        discrepancy_quantity, discrepancy_reason,
        discrepancy_resolution, discrepancy_resolved_at, discrepancy_resolved_by,
        variant:product_variant_id (
          id, variant_name, sku, barcode,
          product:product_id (id, name, product_code)
        )
      )
    `)
    .eq('company_id', companyId)
    .eq('id', shipmentId)
    .single()

  throwOnError(error)
  return (data as unknown as BranchTransferShipment) ?? null
}

export async function createBranchTransferShipment(payload: {
  source_branch_id: string
  source_warehouse_id: string
  source_location_id: string
  destination_branch_id: string
  destination_warehouse_id: string
  destination_location_id: string
  carrier_name?: string
  tracking_number?: string
  notes?: string
  items: Array<{ product_variant_id: string; quantity: number }>
}): Promise<{
  success: boolean
  shipment_id: string
  transfer_number: string
  status: string
}> {
  const res = await callRpc<{
    success: boolean
    shipment_id: string
    transfer_number: string
    status: string
  }>('create_branch_transfer_shipment', {
    p_shipment: payload,
  })
  if (res.error) {
    console.error('create_branch_transfer_shipment RPC failed:', res.error)
    throw new Error(res.error.message || 'Failed to dispatch branch transfer shipment')
  }
  if (!res.data) {
    throw new Error('create_branch_transfer_shipment returned no data')
  }
  return res.data
}

export async function confirmBranchTransferReceipt(
  shipmentId: string,
  receivedItems: Array<{
    product_variant_id: string
    received_quantity: number
    discrepancy_reason?: string
  }>
): Promise<{
  success: boolean
  shipment_id: string
  status: string
  has_discrepancy: boolean
}> {
  const res = await callRpc<{
    success: boolean
    shipment_id: string
    status: string
    has_discrepancy: boolean
  }>('confirm_branch_transfer_receipt', {
    p_shipment_id: shipmentId,
    p_received_items: receivedItems,
  })
  if (res.error) {
    console.error('confirm_branch_transfer_receipt RPC failed:', res.error)
    throw new Error(res.error.message || 'Failed to confirm branch transfer receipt')
  }
  if (!res.data) {
    throw new Error('confirm_branch_transfer_receipt returned no data')
  }
  return res.data
}

export async function cancelBranchTransferShipment(
  shipmentId: string,
  reason?: string
): Promise<{
  success: boolean
  shipment_id: string
  status: string
}> {
  const res = await callRpc<{
    success: boolean
    shipment_id: string
    status: string
  }>('cancel_branch_transfer_shipment', {
    p_shipment_id: shipmentId,
    p_reason: reason ?? null,
  })
  if (res.error) {
    console.error('cancel_branch_transfer_shipment RPC failed:', res.error)
    throw new Error(res.error.message || 'Failed to cancel branch transfer shipment')
  }
  if (!res.data) {
    throw new Error('cancel_branch_transfer_shipment returned no data')
  }
  return res.data
}

export async function resolveBranchTransferDiscrepancy(
  shipmentId: string,
  productVariantId: string,
  resolution: 'write_off' | 'return_to_source',
  notes?: string
): Promise<{
  success: boolean
  shipment_id: string
  product_variant_id: string
  resolution: string
  inventory_document_id: string | null
}> {
  const res = await callRpc<{
    success: boolean
    shipment_id: string
    product_variant_id: string
    resolution: string
    inventory_document_id: string | null
  }>('resolve_branch_transfer_discrepancy', {
    p_shipment_id: shipmentId,
    p_product_variant_id: productVariantId,
    p_resolution: resolution,
    p_notes: notes ?? null,
  })
  if (res.error) {
    console.error('resolve_branch_transfer_discrepancy RPC failed:', res.error)
    throw new Error(res.error.message || 'Failed to resolve branch transfer discrepancy')
  }
  if (!res.data) {
    throw new Error('resolve_branch_transfer_discrepancy returned no data')
  }
  return res.data
}

export async function fetchInTransitStock(branchId?: string): Promise<InTransitStockRow[]> {
  const companyId = await currentCompanyId()
  let query = getTable('v_in_transit_stock')
    .select('*')
    .eq('company_id', companyId)
    .order('dispatched_at', { ascending: false })

  if (branchId && branchId !== 'all') {
    query = query.or(`source_branch_id.eq.${branchId},destination_branch_id.eq.${branchId}`)
  }

  const { data, error } = await query
  throwOnError(error)
  return (data || []) as unknown as InTransitStockRow[]
}


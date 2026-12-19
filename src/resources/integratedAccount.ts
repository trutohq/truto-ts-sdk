import qs from 'qs'
import { ApiClient } from '../apiClient'
import { PaginationOptions, Cursor } from '../pagination'
import { Integration } from './integration.js'
import { EnvironmentIntegration } from './environmentIntegration.js'

export type IntegratedAccount = {
  id: string
  tenant_id: string
  environment_integration_id: string
  context: Record<string, unknown>
  created_at: string
  updated_at: string
  environment_id: string
  integration: Integration
  environment_integration: Omit<EnvironmentIntegration, 'integration'>
}

export type IntegratedAccountTool = {
  resource: string
  method: string
  name: string
  description: string
  query_schema: Record<string, unknown>
  body_schema: Record<string, unknown>
  required: string[]
}

export type IntegratedAccountUpdatePayload = {
  context?: Record<string, unknown>
}

/** Limits how often each visitor address can call an MCP server. */
export type McpServerPerIpLimit = {
  requests: 20 | 60 | 300
  period: 60
}

/** Scoping for an MCP server. When omitted, every tool of the account is offered. */
export type McpServerConfig = {
  /** Method names (`list`, `get`, ...) or the groups `read`, `write` and `custom`. */
  methods?: string[]
  tags?: string[]
  /** Offer only these tools (1 to 500 names). */
  tools?: string[]
  tool_exposure?: 'all' | 'discovery'
  require_api_token_auth?: boolean
  per_ip_limit?: McpServerPerIpLimit | null
}

export type McpServer = {
  id: string
  name: string
  integrated_account_id: string
  config: McpServerConfig
  expires_at: string | null
  created_by?: string
  created_at: string
  updated_at: string
}

/** What `createMcpServer` returns: the server, its `token` (shown only once) and its `url`. */
export type McpServerCreateResult = McpServer & {
  token: string
  url: string
}

export type McpServerCreatePayload = {
  name: string
  config?: McpServerConfig
  /** ISO 8601 time after which the server's token stops working. */
  expires_at?: string | null
}

export type McpServerUpdatePayload = {
  name?: string
  /** Keys sent here replace the same keys of the stored config; other keys stay. */
  config?: McpServerConfig
  expires_at?: string | null
}

export class IntegratedAccountResource {
  constructor(private apiClient: ApiClient) {}
  public list(options?: PaginationOptions) {
    return new Cursor<IntegratedAccount>(
      this.apiClient,
      'integrated-account',
      options
    )
  }
  public get(id: string, queryParams?: Record<string, unknown>) {
    return this.apiClient.get<IntegratedAccount>(
      'integrated-account',
      id,
      queryParams
    )
  }
  public update(
    id: string,
    body: IntegratedAccountUpdatePayload,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.update<
      IntegratedAccount,
      IntegratedAccountUpdatePayload
    >('integrated-account', id, body, queryParams)
  }
  public delete(id: string, queryParams?: Record<string, unknown>) {
    return this.apiClient.delete('integrated-account', id, queryParams)
  }

  public refreshCredentials(id: string, queryParams?: Record<string, unknown>) {
    return this.apiClient.request<{ success: boolean }>(
      `/integrated-account/refresh-credentials`,
      {
        method: 'POST',
        body: JSON.stringify({
          id,
        }),
        queryParams,
      }
    )
  }

  public async tools(
    id: string,
    methods?: string[],
    tags?: string[],
    queryParams?: Record<string, unknown>
  ) {
    return (
      await this.apiClient.list<IntegratedAccountTool>(
        `integrated-account/${id}/tools`,
        {
          ...queryParams,
          methods: methods?.join(','),
          tags: tags?.join(','),
        }
      )
    ).result
  }

  /**
   * Creates an MCP server for an integrated account. The returned `token` is shown only this once.
   * Never retried: a retry after a lost answer could create a second server with its own token.
   */
  public createMcpServer(
    integratedAccountId: string,
    body: McpServerCreatePayload,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.request<McpServerCreateResult>(
      mcpServersPath(integratedAccountId, undefined, queryParams),
      { method: 'POST', body, noRetry: true }
    )
  }

  /** Lists the MCP servers of an integrated account, in one page. */
  public listMcpServers(
    integratedAccountId: string,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.request<{
      result: McpServer[]
      next_cursor: string | null
      limit?: number
    }>(mcpServersPath(integratedAccountId, undefined, queryParams), {
      method: 'GET',
    })
  }

  public getMcpServer(
    integratedAccountId: string,
    mcpServerId: string,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.request<McpServer>(
      mcpServersPath(integratedAccountId, mcpServerId, queryParams),
      { method: 'GET' }
    )
  }

  public updateMcpServer(
    integratedAccountId: string,
    mcpServerId: string,
    body: McpServerUpdatePayload,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.request<McpServer>(
      mcpServersPath(integratedAccountId, mcpServerId, queryParams),
      { method: 'PATCH', body }
    )
  }

  public deleteMcpServer(
    integratedAccountId: string,
    mcpServerId: string,
    queryParams?: Record<string, unknown>
  ) {
    return this.apiClient.request<{ id: string }>(
      mcpServersPath(integratedAccountId, mcpServerId, queryParams),
      { method: 'DELETE' }
    )
  }
}

function mcpServersPath(
  integratedAccountId: string,
  mcpServerId?: string,
  queryParams?: Record<string, unknown>
) {
  const path = `/integrated-account/${encodeURIComponent(
    integratedAccountId
  )}/mcp${
    mcpServerId === undefined ? '' : `/${encodeURIComponent(mcpServerId)}`
  }`
  const queryString = qs.stringify(queryParams)
  return queryString ? `${path}?${queryString}` : path
}

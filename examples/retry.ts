import TrutoApi from '../src'

// Reads: each one is repeated after a rate limit, a 5xx or a broken connection.
// A create goes out again after a 429, 425 or 409, not after a 5xx or a broken
// connection (see "Retry Options" in the README).

const truto = new TrutoApi({
  token: process.env.TRUTO_API_TOKEN as string,
  baseUrl: process.env.TRUTO_API_BASE_URL as string,
})

await Promise.all(
  Array.from({ length: 100 }, async (_, i) => {
    await truto.proxyApi.get(
      '50',
      {
        integrated_account_id: '820b732c-bd4d-4b98-b33e-fda752a368ff',
        resource: 'tickets',
      },
      {
        onRetry: (retryCount, statusCode) => {
          console.log(`Retrying ${i}`, retryCount, statusCode)
        },
        onRateLimited: (retryAfter, retryCount) => {
          console.log(
            `Rate limited ${i}, waiting ${retryAfter}s before retry ${
              retryCount + 1
            }`
          )
        },
      }
    )
  })
)

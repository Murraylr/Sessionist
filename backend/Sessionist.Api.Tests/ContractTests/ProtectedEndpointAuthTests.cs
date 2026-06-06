// PRD §9.7 / §13.9 – Auth-required contract.
// Every protected endpoint must return 401 when no bearer token is supplied.
//
// CURRENT STATUS: all tests FAIL (endpoints return 501 instead of 401).
// TARGET: pass once auth middleware is wired.

using System.Net;
using System.Net.Http.Json;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Asserts that all endpoints behind authentication wall return 401 when
/// the request carries no Authorization header.
/// </summary>
public sealed class ProtectedEndpointAuthTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    public static IEnumerable<object[]> ProtectedGetEndpoints =>
    [
        ["/sync/profiles"],
        ["/vaults"],
        ["/vaults/test-vault-id/audit"],
    ];

    public static IEnumerable<object[]> ProtectedPostEndpoints =>
    [
        ["/vaults"],
        ["/vaults/test-vault-id/invite"],
        ["/vaults/test-vault-id/rotate-key"],
        ["/billing/checkout"],
    ];

    public static IEnumerable<object[]> ProtectedPutEndpoints =>
    [
        ["/sync/profiles"],
    ];

    /// <summary>
    /// GET endpoints without a token → 401.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedGetEndpoints))]
    public async Task Get_WithoutToken_Returns401(string path)
    {
        var response = await _client.GetAsync(path);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// POST endpoints without a token → 401.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPostEndpoints))]
    public async Task Post_WithoutToken_Returns401(string path)
    {
        var response = await _client.PostAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// PUT endpoints without a token → 401.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Theory]
    [MemberData(nameof(ProtectedPutEndpoints))]
    public async Task Put_WithoutToken_Returns401(string path)
    {
        var response = await _client.PutAsJsonAsync(path, new { });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }
}

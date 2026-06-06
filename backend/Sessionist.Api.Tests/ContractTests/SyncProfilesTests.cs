// PRD §9.7 / §13.10 – Zero-knowledge sync: /sync/profiles contracts.
//
// The server stores CIPHERTEXT only.  The API must:
//   PUT /sync/profiles  → accept any opaque blob body (no plaintext field requirements)
//   GET /sync/profiles  → return the stored ciphertext blob for the authed user
//
// The contract asserts the server is blind: it must NOT require or validate
// any plaintext session fields (no "cookies", "localStorage", "origin", etc.
// in PUT input validation or GET output schema).
//
// CURRENT STATUS: all tests FAIL (endpoints return 501).
// TARGET: pass once zero-knowledge sync is implemented.

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Sessionist.Api.Tests.Helpers;
using Xunit;

namespace Sessionist.Api.Tests.ContractTests;

/// <summary>
/// Zero-knowledge profile sync contracts (PRD §13.10).
/// </summary>
public sealed class SyncProfilesTests(ApiFactory factory) : IClassFixture<ApiFactory>
{
    private readonly HttpClient _client = factory.CreateClient();

    private HttpClient AuthClient()
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken());
        return client;
    }

    // ─── PUT /sync/profiles ──────────────────────────────────────────────────

    /// <summary>
    /// PUT with an opaque ciphertext body (base-64 blob, no plaintext fields)
    /// must be accepted with 200 or 204.
    /// The server must not require or validate plaintext session fields.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task Put_OpaqueCiphertextBlob_IsAccepted()
    {
        using var client = AuthClient();

        // This body intentionally looks like a real zero-knowledge payload:
        // an opaque base-64 encoded blob with no readable session data.
        var opaqueBody = new
        {
            profileId = "test-profile-id-1",
            ciphertext = Convert.ToBase64String(Encoding.UTF8.GetBytes("AES-GCM-encrypted-blob-goes-here")),
            iv         = Convert.ToBase64String(new byte[12]),   // 96-bit nonce placeholder
            version    = 1
        };

        var response = await client.PutAsJsonAsync("/sync/profiles", opaqueBody);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// PUT must NOT require plaintext fields like "cookies", "localStorage",
    /// "origin", or "name".  A body with only ciphertext fields is valid.
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task Put_WithNoPlaintextSessionFields_IsNotRejected()
    {
        using var client = AuthClient();

        // Body has ONLY the opaque encrypted fields — no plaintext session data.
        var minimalEncryptedBody = new
        {
            ciphertext = "c2VjcmV0LWVuY3J5cHRlZC1ibG9i",  // base-64 "secret-encrypted-blob"
            iv         = "AAAAAAAAAAAAAAAA",               // 16-char placeholder
        };

        var response = await client.PutAsJsonAsync("/sync/profiles", minimalEncryptedBody);

        // The server must accept (2xx) or reject for a non-schema reason (e.g. missing
        // profileId), but must NOT return 422 complaining about absent plaintext fields.
        Assert.NotEqual(HttpStatusCode.NotImplemented, response.StatusCode);
        Assert.False(
            response.StatusCode == HttpStatusCode.UnprocessableEntity &&
            await BodyContainsPlaintextFieldError(response),
            "Server must not reject the body for missing plaintext session fields (zero-knowledge: server is blind to session contents)");
    }

    // ─── GET /sync/profiles ──────────────────────────────────────────────────

    /// <summary>
    /// GET returns the stored ciphertext blob(s) for the authed user.
    /// The response must NOT contain plaintext session-content fields
    /// (cookies, localStorage values, origin, sessionStorage values).
    /// FAILS NOW: returns 501.
    /// </summary>
    [Fact]
    public async Task Get_ReturnsStoredCiphertextForAuthedUser()
    {
        using var client = AuthClient();

        var response = await client.GetAsync("/sync/profiles");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();

        // The response is a collection of ciphertext blobs.
        // It must be valid JSON.
        using var doc = JsonDocument.Parse(body);

        // The response must not contain plaintext session content fields.
        AssertNoPlaintextSessionFields(doc.RootElement, "/sync/profiles GET response");
    }

    // ─── Helpers ─────────────────────────────────────────────────────────────

    private static readonly HashSet<string> PlaintextSessionFieldNames =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "cookies",
            "localStorage",
            "sessionStorage",
            "cookieValue",
            "storageValue",
            "value",          // guard against generic value fields leaking plaintext
        };

    /// <summary>
    /// Recursively asserts that the JSON element tree contains no known
    /// plaintext-session field names (PRD §13.10: server never stores
    /// plaintext session contents).
    /// </summary>
    private static void AssertNoPlaintextSessionFields(JsonElement element, string context)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in element.EnumerateObject())
            {
                Assert.False(
                    PlaintextSessionFieldNames.Contains(property.Name),
                    $"PRD §13.10 violation: '{property.Name}' is a plaintext session-content field and must never appear in server responses ({context})");

                AssertNoPlaintextSessionFields(property.Value, $"{context}.{property.Name}");
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            int i = 0;
            foreach (var item in element.EnumerateArray())
            {
                AssertNoPlaintextSessionFields(item, $"{context}[{i++}]");
            }
        }
    }

    private static async Task<bool> BodyContainsPlaintextFieldError(HttpResponseMessage response)
    {
        var body = await response.Content.ReadAsStringAsync();
        return body.Contains("cookies", StringComparison.OrdinalIgnoreCase)
            || body.Contains("localStorage", StringComparison.OrdinalIgnoreCase)
            || body.Contains("sessionStorage", StringComparison.OrdinalIgnoreCase);
    }
}

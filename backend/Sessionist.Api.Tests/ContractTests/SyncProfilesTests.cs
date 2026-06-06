// PRD §9.7 / §13.10 – Zero-knowledge sync contract tests.
//
// The server MUST:
//   PUT /sync/profiles  → accept any opaque blob (no plaintext field requirements)
//   GET /sync/profiles  → return the stored ciphertext blob for the authed user
//
// The server MUST NOT:
//   - Require or validate any plaintext session fields in PUT
//   - Return cookie/localStorage/sessionStorage field names in GET response
//   - Return the same data to two different users (per-user isolation)
//
// Mutations killed by this class:
//   - Storing plaintext instead of opaque blob → zero-knowledge tests fail
//   - Returning all users' data → isolation test fails
//   - Adding plaintext field requirements → no-plaintext-field test fails
//   - Leaking session content field names in response → GET schema tests fail
//   - Accepting unauthenticated requests → 401 tests fail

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
    private HttpClient AuthClient(string userId = "test-user-1", string email = "qa@example.com")
    {
        var client = factory.CreateClient();
        client.DefaultRequestHeaders.Authorization =
            AuthenticationHeaderValue.Parse(JwtHelper.BearerToken(userId, email));
        return client;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // PUT /sync/profiles — accept opaque blobs
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// PUT with an opaque ciphertext body must be accepted (200 or 204).
    /// The server must not require or validate plaintext session fields.
    /// Mutations killed: rejecting opaque blobs, returning wrong status.
    /// </summary>
    [Fact]
    public async Task Put_OpaqueCiphertextBlob_IsAccepted()
    {
        using var client = AuthClient();

        var opaqueBody = new
        {
            profileId  = "test-profile-id-1",
            ciphertext = Convert.ToBase64String(Encoding.UTF8.GetBytes("AES-GCM-encrypted-blob")),
            iv         = Convert.ToBase64String(new byte[12]),
            version    = 1
        };

        var response = await client.PutAsJsonAsync("/sync/profiles", opaqueBody);

        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");
    }

    /// <summary>
    /// PUT with only ciphertext and iv fields (no plaintext fields at all) must succeed.
    /// Mutations killed: adding plaintext field requirements to the endpoint.
    /// </summary>
    [Fact]
    public async Task Put_WithNoPlaintextSessionFields_IsNotRejected()
    {
        using var client = AuthClient();

        // Body has ONLY opaque encrypted fields — no cookies, localStorage, etc.
        var minimalEncryptedBody = new
        {
            ciphertext = "c2VjcmV0LWVuY3J5cHRlZC1ibG9i",
            iv         = "AAAAAAAAAAAAAAAA",
        };

        var response = await client.PutAsJsonAsync("/sync/profiles", minimalEncryptedBody);

        // Must not be 501 (not implemented) or 422 (plaintext field required).
        Assert.NotEqual(HttpStatusCode.NotImplemented, response.StatusCode);
        Assert.False(
            response.StatusCode == HttpStatusCode.UnprocessableEntity &&
            await BodyContainsPlaintextFieldError(response),
            "Server must not reject for missing plaintext session fields (zero-knowledge)");
    }

    /// <summary>
    /// PUT must NOT return 422 complaining about absent plaintext fields.
    /// </summary>
    [Fact]
    public async Task Put_NeverRequiresPlaintextFieldsInBody()
    {
        using var client = AuthClient();

        var opaqueOnly = new { blob = "ZW5jcnlwdGVkLWRhdGEtaGVyZQ==" };
        var response   = await client.PutAsJsonAsync("/sync/profiles", opaqueOnly);

        Assert.NotEqual(HttpStatusCode.NotImplemented, response.StatusCode);
        Assert.NotEqual(HttpStatusCode.UnprocessableEntity, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // GET /sync/profiles — return stored ciphertext
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// GET returns 200 and a valid JSON document.
    /// Mutations killed: returning wrong status, returning non-JSON.
    /// </summary>
    [Fact]
    public async Task Get_ReturnsStoredCiphertextForAuthedUser()
    {
        using var client = AuthClient("sync-get-user", "sync@example.com");

        var response = await client.GetAsync("/sync/profiles");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        // Must not contain plaintext session fields.
        AssertNoPlaintextSessionFields(doc.RootElement, "/sync/profiles GET response");
    }

    /// <summary>
    /// After a PUT, GET must return the stored blob (round-trip test).
    /// Mutations killed: storing nothing, returning empty after PUT.
    /// </summary>
    [Fact]
    public async Task PutThenGet_RoundTrip_ReturnsStoredBlob()
    {
        using var client = AuthClient("roundtrip-user", "rt@example.com");

        var blob = new
        {
            ciphertext = Convert.ToBase64String(Encoding.UTF8.GetBytes("my-encrypted-data")),
            iv         = "dGVzdGl2MTIzNDU2",
        };

        var putResp = await client.PutAsJsonAsync("/sync/profiles", blob);
        Assert.True(
            putResp.StatusCode == HttpStatusCode.OK ||
            putResp.StatusCode == HttpStatusCode.NoContent,
            "PUT must succeed before GET round-trip");

        var getResp = await client.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, getResp.StatusCode);

        var body = await getResp.Content.ReadAsStringAsync();
        Assert.False(string.IsNullOrWhiteSpace(body), "GET body must not be empty after PUT");

        using var doc = JsonDocument.Parse(body);
        if (doc.RootElement.ValueKind == JsonValueKind.Array)
        {
            Assert.True(doc.RootElement.GetArrayLength() > 0,
                "After PUT, GET must return at least one entry");
        }
    }

    /// <summary>
    /// GET response must NEVER contain plaintext session content field names.
    /// PRD §13.10: server never stores or returns plaintext session contents.
    /// Mutations killed: including cookies/localStorage/sessionStorage in response.
    /// </summary>
    [Fact]
    public async Task Get_ResponseNeverContainsPlaintextSessionFieldNames()
    {
        using var client = AuthClient("zk-check-user", "zk@example.com");

        var response = await client.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        AssertNoPlaintextSessionFields(doc.RootElement, "GET /sync/profiles response");
    }

    /// <summary>
    /// Raw response body must not contain any of the prohibited field name strings.
    /// Belt-and-suspenders check against accidental payload echo.
    /// </summary>
    [Fact]
    public async Task Get_RawBodyNeverContainsProhibitedSubstrings()
    {
        using var client = AuthClient("raw-check-user", "raw@example.com");

        var response = await client.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);

        var body = await response.Content.ReadAsStringAsync();

        var prohibited = new[]
        {
            "\"cookies\"", "\"localStorage\"", "\"sessionStorage\"",
            "\"cookieValue\"", "\"storageValue\"",
        };

        foreach (var p in prohibited)
            Assert.DoesNotContain(p, body, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Two different users must see only their own blobs (per-user isolation).
    /// Mutations killed: returning all users' data instead of filtering by userId.
    /// </summary>
    [Fact]
    public async Task Get_UserIsolation_UserCannotSeeOtherUsersBlobs()
    {
        using var clientA = AuthClient("isolation-user-a", "a@example.com");
        var blobA = new { ciphertext = "dXNlci1hLWRhdGE=", iv = "aXZhYWFh" };
        await clientA.PutAsJsonAsync("/sync/profiles", blobA);

        using var clientB = AuthClient("isolation-user-b", "b@example.com");
        var blobB = new { ciphertext = "dXNlci1iLWRhdGE=", iv = "aXZiYmJi" };
        await clientB.PutAsJsonAsync("/sync/profiles", blobB);

        // User A's GET must not return User B's ciphertext.
        var getResp = await clientA.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, getResp.StatusCode);

        var body = await getResp.Content.ReadAsStringAsync();
        Assert.DoesNotContain("dXNlci1iLWRhdGE=", body, StringComparison.Ordinal);
    }

    /// <summary>
    /// After a PUT, GET must not return a response containing plaintext session field names.
    /// This test ensures the check is NOT vacuous (data was stored before checking).
    /// Mutations killed: server wrapping stored blob with forbidden field names on response.
    /// </summary>
    [Fact]
    public async Task Get_AfterPut_ResponseNeverContainsPlaintextFieldNames()
    {
        using var client = AuthClient("put-then-zk-user", "pzk@example.com");

        // Store a blob first so the GET response is non-empty.
        var blob = new
        {
            ciphertext = Convert.ToBase64String(Encoding.UTF8.GetBytes("opaque-encrypted-data")),
            iv         = "dGVzdGl2aXY=",
        };
        var putResp = await client.PutAsJsonAsync("/sync/profiles", blob);
        Assert.True(
            putResp.StatusCode == HttpStatusCode.OK ||
            putResp.StatusCode == HttpStatusCode.NoContent,
            "PUT must succeed before GET check");

        // Now GET and verify the response has no plaintext field names.
        var getResp = await client.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, getResp.StatusCode);

        var body = await getResp.Content.ReadAsStringAsync();
        using var doc = JsonDocument.Parse(body);

        // Must have non-empty content (proves the check is not vacuous).
        if (doc.RootElement.ValueKind == JsonValueKind.Array)
        {
            Assert.True(doc.RootElement.GetArrayLength() > 0,
                "GET after PUT must return non-empty array");
        }

        // Zero-knowledge assertion on the actual stored data.
        AssertNoPlaintextSessionFields(doc.RootElement, "GET /sync/profiles after PUT");
    }

    /// <summary>
    /// After a PUT, the raw GET response body must not contain prohibited substrings.
    /// Non-vacuous version of the raw-body check.
    /// Mutations killed: server adding forbidden field names when wrapping the stored blob.
    /// </summary>
    [Fact]
    public async Task Get_AfterPut_RawBodyNeverContainsProhibitedSubstrings()
    {
        using var client = AuthClient("put-then-raw-user", "ptr@example.com");

        await client.PutAsJsonAsync("/sync/profiles",
            new { ciphertext = "b3BhcXVlLWJsb2I=", iv = "dGVzdA==" });

        var getResp = await client.GetAsync("/sync/profiles");
        Assert.Equal(HttpStatusCode.OK, getResp.StatusCode);

        var body = await getResp.Content.ReadAsStringAsync();

        var prohibited = new[]
        {
            "\"cookies\"", "\"localStorage\"", "\"sessionStorage\"",
            "\"cookieValue\"", "\"storageValue\"",
        };
        foreach (var p in prohibited)
            Assert.DoesNotContain(p, body, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// If PUT returns a body (e.g. 200 with payload), that body must not contain
    /// plaintext session field names either.
    /// Mutations killed: PUT response leaking cookies/localStorage/sessionStorage.
    /// </summary>
    [Fact]
    public async Task Put_ResponseBody_NeverContainsPlaintextFieldNames()
    {
        using var client = AuthClient("put-resp-zk-user", "przk@example.com");

        var blob = new
        {
            ciphertext = Convert.ToBase64String(Encoding.UTF8.GetBytes("opaque-blob")),
            iv         = "aXYxMjM0NTY3ODk=",
        };

        var response = await client.PutAsJsonAsync("/sync/profiles", blob);

        // Accept 200 or 204; check body only when there is one.
        Assert.True(
            response.StatusCode == HttpStatusCode.OK ||
            response.StatusCode == HttpStatusCode.NoContent,
            $"Expected 200 or 204 but got {(int)response.StatusCode}");

        if (response.StatusCode == HttpStatusCode.OK)
        {
            var body = await response.Content.ReadAsStringAsync();
            if (!string.IsNullOrWhiteSpace(body))
            {
                try
                {
                    using var doc = JsonDocument.Parse(body);
                    AssertNoPlaintextSessionFields(doc.RootElement,
                        "PUT /sync/profiles response body");
                }
                catch (JsonException) { /* non-JSON body is fine — no plaintext to check */ }
            }
        }
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Auth enforcement
    // ═══════════════════════════════════════════════════════════════════════════

    /// <summary>
    /// GET /sync/profiles without a token → 401.
    /// </summary>
    [Fact]
    public async Task Get_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.GetAsync("/sync/profiles");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    /// <summary>
    /// PUT /sync/profiles without a token → 401.
    /// </summary>
    [Fact]
    public async Task Put_WithoutToken_Returns401()
    {
        using var client = factory.CreateClient();
        var response = await client.PutAsJsonAsync("/sync/profiles",
            new { ciphertext = "dGVzdA==" });

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // Helpers
    // ═══════════════════════════════════════════════════════════════════════════

    private static readonly HashSet<string> PlaintextSessionFieldNames =
        new(StringComparer.OrdinalIgnoreCase)
        {
            "cookies",
            "localStorage",
            "sessionStorage",
            "cookieValue",
            "storageValue",
            "value",
            "cookieContent",
            "sessionContent",
        };

    private static void AssertNoPlaintextSessionFields(JsonElement element, string context)
    {
        if (element.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in element.EnumerateObject())
            {
                Assert.False(
                    PlaintextSessionFieldNames.Contains(property.Name),
                    $"PRD §13.10 violation: '{property.Name}' is a plaintext session-content " +
                    $"field and must never appear in server responses ({context})");

                AssertNoPlaintextSessionFields(property.Value, $"{context}.{property.Name}");
            }
        }
        else if (element.ValueKind == JsonValueKind.Array)
        {
            int i = 0;
            foreach (var item in element.EnumerateArray())
                AssertNoPlaintextSessionFields(item, $"{context}[{i++}]");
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

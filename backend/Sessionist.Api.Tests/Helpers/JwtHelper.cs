// Helper that produces a minimal Bearer token for tests that need auth.
// Because the real JWT validation is not wired yet (501 stubs), this token
// exists solely to provide a non-empty Authorization header so that, once
// auth IS implemented, protected endpoints return the right business response
// rather than 401 from a missing header.
//
// Replace the signing key / claims with real values once §13.9 is built.

namespace Sessionist.Api.Tests.Helpers;

/// <summary>
/// Builds a syntactically valid (but arbitrarily signed) Bearer token for
/// the test harness.  Not cryptographically trusted by any real validator yet.
/// </summary>
public static class JwtHelper
{
    /// <summary>
    /// Returns "Bearer &lt;token&gt;" — use as the Authorization header value.
    /// </summary>
    public static string BearerToken(string userId = "test-user-1", string email = "qa@example.com")
    {
        // Build a minimal HS256 JWT by hand so we have zero external crypto deps
        // in the test project at this stage.  Once the API validates JWTs we will
        // either (a) use the real signing key in test config, or
        // (b) stub / bypass auth in the WebApplicationFactory override.
        var header  = Base64UrlEncode("{\"alg\":\"HS256\",\"typ\":\"JWT\"}");
        var payload = Base64UrlEncode(
            $"{{\"sub\":\"{userId}\",\"email\":\"{email}\",\"exp\":9999999999}}");
        var signature = Base64UrlEncode("stub-sig");
        return $"Bearer {header}.{payload}.{signature}";
    }

    private static string Base64UrlEncode(string plain)
    {
        var bytes = System.Text.Encoding.UTF8.GetBytes(plain);
        return Convert.ToBase64String(bytes)
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
    }
}

// Shared WebApplicationFactory for all integration tests.
// Uses the Program from Sessionist.Api (top-level statements + "public partial class Program {}" seam).

using Microsoft.AspNetCore.Mvc.Testing;

namespace Sessionist.Api.Tests;

/// <summary>
/// Spins up the real ASP.NET Core pipeline in-memory.
/// All tests share a single factory instance via IClassFixture.
/// </summary>
public sealed class ApiFactory : WebApplicationFactory<Program>
{
    // No custom configuration needed for the stub phase.
    // Customise here (e.g. swap DB, inject test JWT signing key) once the
    // real implementation arrives.
}

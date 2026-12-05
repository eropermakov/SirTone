function ConvertTo-SirToneReleaseVersion([string]$Version) {
    # Public SirTone bundles use a three-part numeric version. The prototype
    # number lives in the Git tag rather than the application version.
    if ($Version -cnotmatch '\A(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\z') {
        throw "Invalid release version: '$Version'. Expected MAJOR.MINOR.PATCH."
    }
    return [version]::Parse($Version)
}

function Assert-SirToneChannelAdvances([string]$Version, [string]$Endpoint) {
    $candidate = ConvertTo-SirToneReleaseVersion $Version
    try {
        $published = Invoke-RestMethod -Uri $Endpoint -TimeoutSec 30
    } catch {
        # A channel can be empty before its first publication.
        if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 404) { return }
        throw
    }
    $current = ConvertTo-SirToneReleaseVersion $published.version
    if ($candidate -le $current) {
        throw "Release $candidate must be newer than $current on $Endpoint."
    }
}

function Get-SirToneIosCandidate([string]$Path, [string]$Sha256, [string]$Version, [string]$RepoRoot) {
    if ($Sha256 -notmatch '\A[0-9a-fA-F]{64}\z') { throw 'Supply the SHA-256 from the accepted IPA.' }
    $item = Get-Item -LiteralPath $Path
    if ($item.PSIsContainer -or $item.Extension -ine '.ipa') { throw 'Expected an IPA file.' }
    if ((Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash -ine $Sha256) {
        throw 'Candidate file differs from the accepted IPA.'
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $prefix = 'Payload/SirTone.app/'
    $zip = [IO.Compression.ZipFile]::OpenRead($item.FullName)
    try {
        $entries = @($zip.Entries | Where-Object { $_.FullName -ceq ($prefix + 'Info.plist') })
        if ($entries.Count -ne 1 -or $entries[0].Length -gt 65536) { throw 'Invalid IPA Info.plist.' }
        if ($zip.Entries | Where-Object { $_.FullName -match '(^|/)_CodeSignature/|/embedded\.mobileprovision$' }) {
            throw 'Expected a package without Apple signing for the hub.'
        }
        $reader = [IO.StreamReader]::new($entries[0].Open())
        try { [xml]$plist = $reader.ReadToEnd() } finally { $reader.Dispose() }
    } finally { $zip.Dispose() }

    $values = @{}
    foreach ($key in $plist.SelectNodes('/plist/dict/key')) {
        if ($values.ContainsKey($key.InnerText)) { throw 'Duplicate IPA Info.plist key.' }
        $values[$key.InnerText] = $key.NextSibling
    }
    if ($values.CFBundleIdentifier.InnerText -cne 'studio.serkov.sirtone.mobile' -or
        $values.CFBundleShortVersionString.InnerText -cne $Version -or
        $values.SirToneReleaseChannel.InnerText -cne 'beta' -or
        $values.SirToneAutoAcceptance.Name -cne 'false') {
        throw 'Candidate must be the matching iPhone beta build with Auto acceptance disabled.'
    }
    if ($values.SirToneBuildID.InnerText -cnotmatch ('\A' + [regex]::Escape($Version) + '-beta-([0-9a-f]{7,40})\z')) {
        throw 'Candidate Build ID has no commit.'
    }
    $revision = (git -C $RepoRoot rev-parse --verify "$($Matches[1])^{commit}")
    if ($LASTEXITCODE -ne 0) { throw 'Candidate commit does not exist in this checkout.' }
    git -C $RepoRoot merge-base --is-ancestor $revision HEAD
    if ($LASTEXITCODE -ne 0) { throw 'Candidate commit is outside the current branch history.' }
    return @{ Path = $item.FullName; Revision = $revision; BuildId = $values.SirToneBuildID.InnerText }
}

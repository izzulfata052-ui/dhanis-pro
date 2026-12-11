<#
.SYNOPSIS
    Prints a Markdown summary of detected environment versions without secrets.
#>
[CmdletBinding()]
param()

& (Join-Path $PSScriptRoot 'check-environment.ps1')

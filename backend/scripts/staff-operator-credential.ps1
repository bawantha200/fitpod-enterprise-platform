if (-not ('FitPodStaffOperatorVault' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class FitPodStaffOperatorVault
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct Credential
    {
        public uint Flags, Type;
        public string TargetName, Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist, AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias, UserName;
    }

    [DllImport("Advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredRead(string target, uint type, uint flags, out IntPtr credential);

    [DllImport("Advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredWrite(ref Credential credential, uint flags);

    [DllImport("Advapi32.dll")]
    private static extern void CredFree(IntPtr credential);

    private const string Target = "FitPod/StaffRuntime/production";

    public static string Read()
    {
        IntPtr pointer;
        if (!CredRead(Target, 1, 0, out pointer))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        try
        {
            var item = (Credential)Marshal.PtrToStructure(pointer, typeof(Credential));
            return Marshal.PtrToStringUni(item.CredentialBlob, (int)item.CredentialBlobSize / 2);
        }
        finally { CredFree(pointer); }
    }

    public static void Write(string secret)
    {
        IntPtr blob = Marshal.StringToCoTaskMemUni(secret);
        try
        {
            var item = new Credential { Type = 1, TargetName = Target, UserName = "fitpod_staff_app",
                CredentialBlob = blob, CredentialBlobSize = (uint)(secret.Length * 2), Persist = 2 };
            if (!CredWrite(ref item, 0))
                throw new Win32Exception(Marshal.GetLastWin32Error());
        }
        finally { Marshal.ZeroFreeCoTaskMemUnicode(blob); }
    }
}
'@
}

function Get-FitPodStaffOperatorCredential {
    [FitPodStaffOperatorVault]::Read()
}

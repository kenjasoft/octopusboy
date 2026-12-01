// Print the CGWindowID of the one on-screen Wine window titled "OctopusBoy".
// Output: "id owner w h" (points). Exit 1 when there is not exactly one match.
// Only matching windows are printed; no other window names leave this script.
import CoreGraphics
import Foundation

let title = "OctopusBoy"
let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
var hits: [String] = []
for w in list {
  guard (w[kCGWindowName as String] as? String) == title,
        (w[kCGWindowLayer as String] as? Int) == 0 else { continue }
  let owner = w[kCGWindowOwnerName as String] as? String ?? ""
  guard owner.lowercased().contains("wine") || owner.lowercased().contains("octopus") else { continue }
  let id = w[kCGWindowNumber as String] as? Int ?? 0
  let b = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  let wd = (b["Width"] as? NSNumber)?.intValue ?? 0
  let ht = (b["Height"] as? NSNumber)?.intValue ?? 0
  hits.append("\(id) \(owner.replacingOccurrences(of: " ", with: "_")) \(wd) \(ht)")
}
if hits.count != 1 { FileHandle.standardError.write("matches: \(hits.count)\n".data(using: .utf8)!); exit(1) }
print(hits[0])

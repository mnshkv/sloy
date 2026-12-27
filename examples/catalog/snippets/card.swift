import SwiftUI

struct IdeaCard: View {
    let n: Int
    let add: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Text("Идей · \(n)")
                .frame(
                    maxWidth: .infinity,
                    alignment: .leading
                )
            Button("+1", action: add)
                .buttonStyle(.borderedProminent)
        }
        .padding(16)
        .background(
            .background,
            in: RoundedRectangle(cornerRadius: 20)
        )
    }
}

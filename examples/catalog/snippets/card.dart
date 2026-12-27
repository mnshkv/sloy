import 'package:flutter/material.dart';

class IdeaCard extends StatelessWidget {
  const IdeaCard({
    super.key,
    required this.n,
    required this.add,
  });
  final int n;
  final VoidCallback add;

  @override
  Widget build(BuildContext context) {
    return Material(
      borderRadius: BorderRadius.circular(20),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Expanded(child: Text('Идей · $n')),
            const SizedBox(width: 12),
            FilledButton(
              onPressed: add,
              child: const Text('+1'),
            ),
          ],
        ),
      ),
    );
  }
}
